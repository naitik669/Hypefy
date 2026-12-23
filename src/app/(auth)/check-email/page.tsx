import { CodeScreen } from "@/components/auth/CodeScreen";

export default async function CheckEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string }>;
}) {
  const { email } = await searchParams;
  return <CodeScreen kind="signup" email={email ?? ""} />;
}
