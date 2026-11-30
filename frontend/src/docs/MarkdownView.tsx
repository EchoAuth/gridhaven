import { useMemo } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Link } from "react-router";
import { useBasePath } from "../auth/readOnly";
import type { PageLink } from "../api/types";
import { wikiToMarkdown } from "./slug";

interface Props {
  body: string;
  links?: PageLink[];
  /** Called when a link to a missing page is clicked. */
  onMissing?: (slug: string, label: string) => void;
}

export default function MarkdownView({ body, links = [], onMissing }: Props) {
  const base = useBasePath();
  const missing = useMemo(
    () => new Set(links.filter((l) => !l.exists).map((l) => l.slug)),
    [links],
  );
  const source = useMemo(() => wikiToMarkdown(body), [body]);

  if (!body.trim()) return <p className="docs-empty-preview">Nothing written yet.</p>;

  return (
    <div className="md">
      <Markdown
        remarkPlugins={[remarkGfm]}
        components={{
          a({ href, children }) {
            if (href && href.startsWith("/docs/")) {
              const slug = href.slice("/docs/".length);
              const isMissing = missing.has(slug);
              return (
                <Link
                  to={`${base}${href}`}
                  className={isMissing ? "wikilink wikilink--missing" : "wikilink"}
                  onClick={(e) => {
                    if (isMissing && onMissing) {
                      e.preventDefault();
                      onMissing(slug, e.currentTarget.textContent ?? slug);
                    }
                  }}
                >
                  {children}
                </Link>
              );
            }
            return (
              <a href={href} target="_blank" rel="noreferrer noopener">
                {children}
              </a>
            );
          },
        }}
      >
        {source}
      </Markdown>
    </div>
  );
}
