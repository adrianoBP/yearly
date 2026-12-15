// Known tags only, so plain text like Teams' "<https://…>" links isn't mistaken for HTML
const HTML_TAG =
  /<\/?(a|b|i|u|s|em|strong|br|p|div|span|font|ul|ol|li|h[1-6]|hr|img|table|thead|tbody|tr|td|th|blockquote|pre|code|sub|sup|small)\b[^>]*>/i;

/**
 * Event description as HTML for [innerHTML], which still runs it through Angular's sanitizer.
 * Google stores HTML, so that passes through; plain text is read as basic Markdown.
 * Markdown typed in Google's own editor arrives as HTML lines between <br>s, so those lines get the same treatment.
 */
export function descriptionHtml(text: string | null | undefined): string {
  if (!text) return '';
  const isHtml = HTML_TAG.test(text);
  // In HTML, newlines count too (Yearly's textarea adds them), except "<br>\n" (one break) and source formatting after block tags
  const lines = isHtml
    ? text
        // Angular's sanitizer keeps class, which would let an invite borrow the app's own button styles
        .replace(/(?<=[\s"'/])class\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]*)/gi, '')
        .split(/<br\s*\/?>(?:\r?\n)?|(?<!<\/?(?:ul|ol|li|p|div|h[1-6]|table|thead|tbody|tr|td|th|blockquote|hr)\b[^>]*>)\r?\n/i)
    : text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').split(/\r?\n/);

  let html = '';
  let prev = '';
  for (const line of lines) {
    const heading = line.match(/^\s*(#{1,6})\s+(.*)/);
    const item = heading ? null : line.match(/^\s*[-*+]\s+(.*)/);
    const kind = heading ? 'h' : item ? 'li' : 'text';
    if (prev === 'li' && kind !== 'li') html += '</ul>';
    if (kind === 'li' && prev !== 'li') html += '<ul>';
    if (kind === 'text' && prev === 'text') html += '<br>';

    const content = heading?.[2] ?? item?.[1] ?? line;
    const task = content.match(/^\s*\[([ xX])\]\s+(.*)/);
    let body = inline(task ? task[2] : content, !isHtml);
    // The box is drawn in CSS (.task::before in the event editor)
    if (task) body = `<span class="task${task[1] === ' ' ? '' : ' done'}">${body}</span>`;
    html += heading ? `<h${heading[1].length}>${body}</h${heading[1].length}>` : item ? `<li>${body}</li>` : body;
    prev = kind;
  }
  return prev === 'li' ? html + '</ul>' : html;
}

function inline(text: string, links: boolean): string {
  if (links) {
    text = text.replace(
      /\[([^\]]+)\]\(((?:https?:\/\/|mailto:)[^\s)]+)\)|(https?:\/\/(?:[^\s<&]|&amp;)*[^\s<&.,!?)])/g,
      (_, label, url, bare) => `<a href="${url ?? bare}">${label ?? bare}</a>`
    );
  }
  // Emphasis only in the text between tags, never inside them (URLs, attributes)
  return text
    .split(/(<[^>]*>)/)
    .map((part, i) =>
      i % 2
        ? part
        : part.replace(/\*\*(.+?)\*\*|\b__(.+?)__\b/g, '<b>$1$2</b>').replace(/\*(.+?)\*|\b_(.+?)_\b/g, '<i>$1$2</i>')
    )
    .join('');
}
