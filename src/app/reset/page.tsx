import { ResetForm } from "@/components/auth";

export default async function Reset({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  return <ResetForm token={(await searchParams).token ?? ""} />;
}
