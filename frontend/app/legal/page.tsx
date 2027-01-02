import type { Metadata } from "next";
import LegalPage from "../../components/LegalPage";

export const metadata: Metadata = {
  title: "ApexKadi Legal",
  description: "ApexKadi privacy and service terms.",
};

export default function LegalRoute() {
  return <LegalPage />;
}
