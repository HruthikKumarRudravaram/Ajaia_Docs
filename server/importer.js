import path from 'node:path';
import mammoth from 'mammoth';
import { marked } from 'marked';
import sanitizeHtml from 'sanitize-html';
import { HttpError } from './errors.js';

export const SUPPORTED_EXTENSIONS = ['.txt', '.md', '.markdown', '.docx'];
export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB

/**
 * Only the tags the editor can actually render survive. Anything else
 * (scripts, styles, images, tables) is stripped on the way in, so stored
 * content is always safe to render and always round-trips through the editor.
 */
export function sanitizeContent(html) {
  return sanitizeHtml(html, {
    allowedTags: ['p', 'h1', 'h2', 'h3', 'strong', 'b', 'em', 'i', 'u', 's', 'ul', 'ol', 'li',
      'blockquote', 'code', 'pre', 'br', 'hr', 'a'],
    allowedAttributes: { a: ['href', 'target', 'rel'] },
    allowedSchemes: ['http', 'https', 'mailto'],
    transformTags: {
      h4: 'h3', h5: 'h3', h6: 'h3', // editor supports H1–H3
    },
  });
}

function escapeHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function textToHtml(text) {
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .map((para) => `<p>${escapeHtml(para).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

/** Converts an uploaded file buffer into { title, html }. Throws HttpError(400) for bad input. */
export async function fileToDocument(originalName, buffer) {
  const ext = path.extname(originalName || '').toLowerCase();
  if (!SUPPORTED_EXTENSIONS.includes(ext)) {
    throw new HttpError(400, `Unsupported file type "${ext || 'none'}". Supported: ${SUPPORTED_EXTENSIONS.join(', ')}`);
  }
  if (!buffer || buffer.length === 0) throw new HttpError(400, 'The uploaded file is empty.');

  let html;
  if (ext === '.docx') {
    try {
      ({ value: html } = await mammoth.convertToHtml({ buffer }));
    } catch {
      throw new HttpError(400, 'Could not read that .docx file. Is it a valid Word document?');
    }
  } else {
    const text = buffer.toString('utf8');
    if (text.includes('\u0000')) throw new HttpError(400, 'That file looks binary, not text.');
    html = ext === '.txt' ? textToHtml(text) : await marked.parse(text);
  }

  const clean = sanitizeContent(html).trim();
  if (!clean) throw new HttpError(400, 'No readable content was found in that file.');
  const title = path.basename(originalName, path.extname(originalName)).slice(0, 200) || 'Imported document';
  return { title, html: clean };
}
