import { redirect } from "next/navigation";

// Public by design (test/auth/sweep.ts PUBLIC_PAGES): reads no data. The jobs list becomes home in phase 3.
export default function HomePage() {
  redirect("/profile");
}
