import { AdminPanel } from "@/components/AdminPanel";

export const dynamic = "force-dynamic";

export default async function AdminPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return (
    <main className="min-h-screen bg-[linear-gradient(180deg,#eef5f2,#f7f5f0)]">
      <AdminPanel slug={slug} />
    </main>
  );
}
