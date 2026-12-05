import { redirect } from "next/navigation";

// Public by design (test/auth/sweep.ts PUBLIC_PAGES): reads no data. The jobs list is home.
export default function HomePage() {
  redirect("/jobs");
}
