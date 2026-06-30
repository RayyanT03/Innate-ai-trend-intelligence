import type { Metadata } from "next";
import MainLandingClient from "@/components/main/MainLandingClient";

export const metadata: Metadata = {
  title: "Innate AI Intelligence Hub",
};

export default function LandingPage() {
  return <MainLandingClient />;
}
