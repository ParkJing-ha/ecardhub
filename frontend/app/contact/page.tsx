import type { Metadata } from "next";
import ContactPage from "../../components/ContactPage";

export const metadata: Metadata = {
  title: "Contact ApexKadi",
  description: "Contact the ApexKadi team for help with your invitations and events.",
};

export default function ContactRoute() {
  return <ContactPage />;
}
