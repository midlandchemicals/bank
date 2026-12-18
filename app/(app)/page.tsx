import { redirect } from "next/navigation";
import { homeFor, requireUser } from "@/lib/auth";

export default async function Index() {
  const me = await requireUser();
  redirect(homeFor(me.role));
}
