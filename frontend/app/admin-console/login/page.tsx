import AdminAuthScreen from "@/components/admin-console/auth/AdminAuthScreen";

export const metadata = { title: "Administrator sign in | ApexKadi" };

export default function AdminConsoleLoginPage() {
  return <AdminAuthScreen mode="login" />;
}
