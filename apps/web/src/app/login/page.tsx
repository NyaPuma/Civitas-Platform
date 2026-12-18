import { redirect } from "next/navigation";
import { LoginForm } from "@/components/login-form";
import { getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const tenant = await resolveTenant();
  if (!tenant) {
    return (
      <main className="shell narrow">
        <section className="card">
          <h1>Unknown municipality</h1>
          <p>This address is not linked to a municipality.</p>
        </section>
      </main>
    );
  }
  const session = await getSession();
  if (session) redirect("/");
  return (
    <main className="shell narrow">
      <section className="card">
        <p className="eyebrow">{tenant.name}</p>
        <h1>Sign in</h1>
        <p className="muted">Use the account issued by your municipality.</p>
        <LoginForm />
      </section>
    </main>
  );
}
