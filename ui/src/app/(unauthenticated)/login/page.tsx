import { LoginView } from "../_components/login-view";
import { getSiteStatsServer } from "@/api/home/home.server";
import { resolveLocaleFromParams } from "@/i18n/server";
import { staticPageMetadata } from "@/core/seo/page-metadata";

export const generateMetadata = staticPageMetadata("/login", "login");

export default async function LoginPage({ params }: { params?: Promise<{ locale?: string }> }) {
    const stats = await getSiteStatsServer(await resolveLocaleFromParams(params));
    return <LoginView stats={stats} />;
}
