import AdminAuthScreen from "@/components/admin-console/auth/AdminAuthScreen";

export const metadata = { title: "Administrator account recovery | ApexKadi" };

export default function AdminConsoleRecoverPage() {
  return <AdminAuthScreen mode="recover" />;
}
