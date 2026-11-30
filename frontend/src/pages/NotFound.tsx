import { Link } from "react-router";

export default function NotFound() {
  return (
    <section className="page" aria-labelledby="nf-title">
      <h2 id="nf-title">Page not found</h2>
      <p className="page__lede">
        Nothing lives at this address. <Link to="/canvas">Back to Canvas</Link>
      </p>
    </section>
  );
}
