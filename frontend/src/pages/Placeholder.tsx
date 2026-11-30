export default function Placeholder({ title, text }: { title: string; text: string }) {
  return (
    <section className="page" aria-labelledby="ph-title">
      <h2 id="ph-title">{title}</h2>
      <p className="page__lede">{text}</p>
    </section>
  );
}
