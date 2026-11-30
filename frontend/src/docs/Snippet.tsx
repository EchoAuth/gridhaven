/** Renders an FTS snippet: only literal <mark>/</mark> become elements; everything else is text. */
export default function Snippet({ text }: { text: string }) {
  const parts = text.split(/(<mark>|<\/mark>)/);
  const out: React.ReactNode[] = [];
  let inMark = false;
  parts.forEach((part, i) => {
    if (part === "<mark>") inMark = true;
    else if (part === "</mark>") inMark = false;
    else if (part) out.push(inMark ? <mark key={i}>{part}</mark> : part);
  });
  return <>{out}</>;
}
