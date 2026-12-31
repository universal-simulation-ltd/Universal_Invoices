import { saveBlob } from '@unisim/media/save';
import { mailtoHref, type Mail } from '../lib/send';
import { tr } from '../i18n/tr';

/**
 * Hand a document and its message to the device's own mail. On a phone, the
 * share sheet takes the PDF and the words together. On a computer, where a
 * mail link cannot carry a file, the PDF is saved and the mail app opens with
 * the message written: the file is attached by hand. Nothing is sent from
 * here, and nothing is uploaded. Returns what to tell the person, or null
 * when they closed the share sheet.
 */
export async function handToMail(pdf: Blob, fileName: string, mail: Mail): Promise<string | null> {
  const file = new File([pdf], fileName, { type: 'application/pdf' });
  const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  if (touch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: mail.subject, text: mail.body });
      return tr('Handed to the app you chose.');
    } catch (e) {
      if ((e as DOMException)?.name === 'AbortError') return null;
      // The sheet would not take it: fall through to the mail link.
    }
  }
  await saveBlob(pdf, fileName);
  location.href = mailtoHref(mail);
  return tr('Your mail app has the message. The PDF is in your downloads: attach it before you send.');
}
