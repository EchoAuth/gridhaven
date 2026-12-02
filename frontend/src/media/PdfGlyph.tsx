import { Icon } from "../icons/Icon";

/** Page with a folded corner and two text lines, for PDF manuals. */
export default function PdfGlyph() {
  return (
    <Icon width={20} height={20} className="media-pdf">
      <path d="M5 2.5h7l3 3v12H5z" />
      <path d="M12 2.5v3h3M7.5 10h5M7.5 13h3" />
    </Icon>
  );
}
