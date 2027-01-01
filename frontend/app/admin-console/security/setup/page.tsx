import AdminAuthScreen from "@/components/admin-console/auth/AdminAuthScreen";

export const metadata = { title: "Administrator security setup | ApexKadi" };

export default function AdminConsoleSecuritySetupPage() {
  return <AdminAuthScreen mode="setup" />;
}
