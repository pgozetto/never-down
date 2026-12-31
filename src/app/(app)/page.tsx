import { Calendar } from "@/components/calendar";
import { requirePage } from "@/lib/session";

export default async function Home() {
  await requirePage();
  return <Calendar />;
}
