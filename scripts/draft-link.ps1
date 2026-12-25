# A draft (JSON) in, a link out that offers it in Universal Invoices.
# Windows equivalent of draft-link.mjs. The format: docs/draft-link.md.
#
#   Usage:  .\scripts\draft-link.ps1 draft.json [-Open] [-Base <app address>]
#
# -Open opens the link in the default browser instead of printing it.
# Nothing is sent anywhere.

param(
  [Parameter(Mandatory = $true)][string]$File,
  [switch]$Open,
  [string]$Base = 'https://opensource.unisim.co.uk/invoices/'
)

$ErrorActionPreference = 'Stop'
$text = [IO.File]::ReadAllText((Resolve-Path $File).Path)
$draft = $text | ConvertFrom-Json
if (-not $draft.kind) {
  Write-Error 'The draft needs a "kind": estimate, quote, proforma, invoice, credit-note or delivery-note.'
}

# The file's own text, not ConvertTo-Json: that flattens anything nested deeply.
$bytes = [Text.Encoding]::UTF8.GetBytes($text)
$out = New-Object IO.MemoryStream
$gzip = New-Object IO.Compression.GZipStream($out, [IO.Compression.CompressionMode]::Compress)
$gzip.Write($bytes, 0, $bytes.Length)
$gzip.Dispose()
$code = [Convert]::ToBase64String($out.ToArray()).Replace('+', '-').Replace('/', '_').TrimEnd('=')

$link = "$Base#draft=$code"
if ($link.Length -gt 30000) {
  Write-Warning "This link is $([math]::Round($link.Length / 1000)) KB. Some browsers and chat apps cut links over 30 KB short."
}
if ($Open) { Start-Process $link } else { $link }
