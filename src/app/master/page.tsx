import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import MasterChat from "./master-chat";

export const dynamic = "force-dynamic";

export default async function MasterPage() {
  const session = await auth();
  if (!session?.user?.establishmentId) redirect("/login");
  const userName = session.user.name ?? session.user.email ?? "";

  return (
    <>
      <header className="topbar">
        <strong>Gestión Bar</strong>
        <Link href="/dashboard">Panel</Link>
        <Link href="/master">Máster IA</Link>
        <span style={{ marginLeft: "auto", fontSize: 13 }}>{userName}</span>
      </header>
      <main>
        <h1>Máster de rol con IA</h1>
        <p style={{ fontSize: 14, color: "#6b675c", marginTop: -8 }}>
          Pega el manual, las fichas de los personajes y, si quieres, una aventura. Elige el tono y la
          personalidad del Máster; él dirigirá la partida y gestionará las tiradas según las reglas.
        </p>
        <MasterChat />
      </main>
    </>
  );
}
