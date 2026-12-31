// signRequest.ts: a document sent to its client to sign, through Universal
// Signatures' own service (the same tables and functions its website uses:
// Universal_Signatures src/lib/signRequests.ts). The client signs in their
// browser with no account; this side needs one, so they know who sent it.
//
// Free and uncounted, with the server's daily cap per sender. Nothing is
// uploaded by this app anywhere else.

import { consumeHostedUpload, createSignRequest, deleteSignRequest, HOSTED_BUCKET, refundHostedUpload, type useUniversal } from '@unisim/sdk';
import { pdfFileName } from '../lib/convert';
import type { InvoiceDoc } from '../lib/types';
import { pdfToBeSigned, withSignedCopy } from './signing';

type Supabase = ReturnType<typeof useUniversal>['supabase'];

const SIGN_PRODUCT = 'pdf_sign';

/**
 * Where a client signs. Emailed to somebody else, so it is the public site,
 * never this app's own origin (inside the phone app that is not a web address).
 */
export const SIGNATURES_URL = import.meta.env.VITE_SIGNATURES_PUBLIC_URL || 'https://opensource.unisim.co.uk/signatures/';
export const signerLink = (token: string) => `${SIGNATURES_URL}?signdoc=${token}`;
export const certificateLink = (certId: string) => `${SIGNATURES_URL}verify/${certId}`;

const stem = (name: string) =>
  name
    .replace(/\.pdf$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '') || 'document';

function base64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export type SendFailure = 'storage' | 'create' | 'email' | 'rate_limited' | 'prepare';
export type SendResult = { ok: true; request: NonNullable<InvoiceDoc['signRequest']> } | { ok: false; why: SendFailure };

/**
 * Store the PDF (with its signing place written in), make the request and
 * email the client their link. Anything half-made is taken back down.
 */
export async function sendToBeSigned(
  supabase: Supabase,
  input: { doc: InvoiceDoc; to: string; sender: { id: string; email: string }; orgId: string | null },
): Promise<SendResult> {
  let bytes: Uint8Array;
  try {
    bytes = await pdfToBeSigned(input.doc);
  } catch {
    return { ok: false, why: 'prepare' };
  }
  const fileName = pdfFileName(input.doc);
  const folder = input.orgId ?? `personal/${input.sender.id}`;
  const path = `${folder}/${SIGN_PRODUCT}/${crypto.randomUUID()}-${stem(fileName)}.pdf`;

  const consumed = await consumeHostedUpload(supabase, { product: SIGN_PRODUCT, storagePath: path, fileName, sizeBytes: bytes.byteLength });
  if (!consumed.ok || !consumed.upload_id) return { ok: false, why: 'storage' };
  const uploadId = consumed.upload_id;
  const takeDown = async (requestId?: string) => {
    if (requestId) await deleteSignRequest(supabase, requestId);
    await supabase.storage.from(HOSTED_BUCKET).remove([path]);
    await refundHostedUpload(supabase, uploadId);
  };

  const { error: upErr } = await supabase.storage.from(HOSTED_BUCKET).upload(path, new Blob([bytes as BlobPart], { type: 'application/pdf' }), { contentType: 'application/pdf', upsert: true });
  if (upErr) {
    await refundHostedUpload(supabase, uploadId);
    return { ok: false, why: 'storage' };
  }

  const created = await createSignRequest(supabase, { orgId: input.orgId, uploadId, docName: fileName, requesterEmail: input.sender.email, recipientEmail: input.to });
  const token = created.parties?.find((p) => p.role === 'recipient')?.token;
  if (!created.ok || !created.requestId || !token) {
    await takeDown(created.requestId);
    return { ok: false, why: 'create' };
  }

  let sent: { ok?: boolean; code?: string } | null = null;
  try {
    const { data, error } = await supabase.functions.invoke('send-sign-request', {
      body: { app: 'signatures', to: input.to, link: signerLink(token), docName: fileName, senderName: input.sender.email, pdfBase64: base64(bytes) },
    });
    if (error) {
      const ctx = (error as { context?: Response }).context;
      sent = ctx && typeof ctx.json === 'function' ? await ctx.json().catch(() => null) : null;
    } else sent = data as { ok?: boolean; code?: string } | null;
  } catch {
    sent = null;
  }
  if (!sent?.ok) {
    // Never leave a request the client was not told about.
    await takeDown(created.requestId);
    return { ok: false, why: sent?.code === 'rate_limited' ? 'rate_limited' : 'email' };
  }
  return { ok: true, request: { id: created.requestId, certId: created.certId, to: input.to, at: Date.now(), state: 'pending' } };
}

/**
 * What the server says of the requests still waiting: the documents that have
 * changed, to be saved. A signed one brings its signed copy back when the
 * store lets this account read it; if not, the document is still marked
 * accepted, with the link to its certificate.
 */
export async function checkSignRequests(supabase: Supabase, documents: InvoiceDoc[]): Promise<InvoiceDoc[]> {
  const waiting = documents.filter((d) => d.signRequest?.state === 'pending');
  if (!waiting.length) return [];
  const { data, error } = await supabase
    .from('pdf_sign_requests')
    .select('id, status, latest_storage_path')
    .in(
      'id',
      waiting.map((d) => d.signRequest!.id),
    );
  if (error || !data) return [];
  const rows = new Map((data as { id: string; status: string; latest_storage_path: string | null }[]).map((r) => [r.id, r]));
  const changed: InvoiceDoc[] = [];
  for (const doc of waiting) {
    const request = doc.signRequest!;
    const row = rows.get(request.id);
    if (!row) continue;
    if (row.status === 'declined') {
      changed.push({ ...doc, status: 'declined', signRequest: { ...request, state: 'declined' } });
    } else if (row.status === 'completed' || row.status === 'signed') {
      const done = { ...doc, signRequest: { ...request, state: 'signed' as const } };
      const verifyUrl = request.certId ? certificateLink(request.certId) : undefined;
      let bytes: Uint8Array | null = null;
      if (row.latest_storage_path) {
        const file = await supabase.storage.from(HOSTED_BUCKET).download(row.latest_storage_path);
        if (file.data) bytes = new Uint8Array(await file.data.arrayBuffer());
      }
      changed.push(bytes ? withSignedCopy(done, bytes, pdfFileName(doc), { verifyUrl }) : { ...done, status: doc.status === 'paid' ? doc.status : 'accepted' });
    }
  }
  return changed;
}
