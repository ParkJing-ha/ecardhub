import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";

export default async function EventManagementLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/auth");
  if (user.role === "usher") redirect("/dashboard?view=qr-verify");
  return children;
}
