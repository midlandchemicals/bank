import { requireUser } from "@/lib/auth";
import { loadSettings } from "@/lib/claims";
import { asUser } from "@/lib/db";
import { SettingsView } from "./SettingsView";

export default async function SettingsPage() {
  const me = await requireUser(["admin"]);
  const settings = await asUser(me.id, loadSettings);
  return <SettingsView initial={settings} />;
}
