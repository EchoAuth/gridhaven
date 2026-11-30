import { Link } from "react-router";
import { useBasePath } from "../auth/readOnly";

export default function NotFound() {
  const base = useBasePath();
  return (
    <section className="page" aria-labelledby="nf-title">
      <h2 id="nf-title">Page not found</h2>
      <p className="page__lede">
        Nothing lives at this address. <Link to={`${base}/canvas`}>Back to Canvas</Link>
      </p>
    </section>
  );
}
