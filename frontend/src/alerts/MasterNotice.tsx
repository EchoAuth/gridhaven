import { useEffect, useState } from "react";
import { api } from "../api/client";
import AlertsLink from "./AlertsLink";
import "./alerts.css";

/** One-line notice when the master alert switch is off. Renders nothing otherwise or on error. */
export default function MasterNotice() {
  const [off, setOff] = useState(false);
  useEffect(() => {
    let live = true;
    Promise.resolve()
      .then(() => api.alerts.master.get())
      .then((m) => live && setOff(m?.enabled === false))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  if (!off) return null;
  return (
    <p className="al-notice" role="status">
      Alert sending is paused for everything. Turn it on in <AlertsLink>Alerts</AlertsLink>.
    </p>
  );
}
