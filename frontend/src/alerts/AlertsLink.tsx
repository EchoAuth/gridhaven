import { useInRouterContext, Link } from "react-router";
import { useBasePath } from "../auth/readOnly";

/** Link to the Alerts page that also renders outside a router (isolated tests). */
export default function AlertsLink({ children }: { children: string }) {
  const base = useBasePath();
  const inRouter = useInRouterContext();
  const to = `${base}/alerts`;
  return inRouter ? <Link to={to}>{children}</Link> : <a href={to}>{children}</a>;
}
