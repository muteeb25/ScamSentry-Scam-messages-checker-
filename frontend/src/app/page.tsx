import { ScamChecker } from "@/components/scam-checker";
import { AuthGate } from "@/components/auth-gate";

export default function Home() {
  return <AuthGate><ScamChecker /></AuthGate>;
}
