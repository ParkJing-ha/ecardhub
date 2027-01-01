import AdminAuthScreen from "@/components/admin-console/auth/AdminAuthScreen";

export const metadata = { title: "Verify administrator sign in | ApexKadi" };

export default function AdminConsoleVerifyPage() {
  return <AdminAuthScreen mode="verify" />;
}
