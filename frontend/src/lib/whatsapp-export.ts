export type ExportedMessage = { id: number; timestamp: string; sender: string; text: string };

const messageStart = /^\[?(\d{1,4}[/.\-]\d{1,2}[/.\-]\d{2,4},?\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s?[AP]M)?)\]?(?:\s+-\s+|\s+)([^:]{1,120}):\s?(.*)$/i;

export function parseWhatsAppExport(contents: string): ExportedMessage[] {
  const messages: ExportedMessage[] = [];
  let current: ExportedMessage | null = null;
  for (const line of contents.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const match = line.match(messageStart);
    if (match) {
      if (current && keepMessage(current.text)) messages.push(current);
      current = { id: messages.length, timestamp: match[1], sender: match[2].trim(), text: match[3] };
    } else if (current && line.trim()) {
      current.text += `\n${line}`;
    }
  }
  if (current && keepMessage(current.text)) messages.push(current);
  return messages.map((item, id) => ({ ...item, id }));
}

function keepMessage(text: string) {
  const normalized = text.trim().toLowerCase();
  return Boolean(normalized) && !/^<(?:media|image|video|audio|sticker|document) omitted>$/i.test(normalized);
}
