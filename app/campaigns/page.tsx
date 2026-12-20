import { redirect } from "next/navigation";

// Loop 115 Note 2: /campaigns without a slug goes to Discover instead
// of a not-found page.
export default function CampaignsIndex() {
  redirect("/discover");
}
