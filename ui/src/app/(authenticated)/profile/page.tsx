import { Suspense } from "react";

import { SettingsView } from "@/core/components/other/settings/settings-view";
import { staticPageMetadata } from "@/core/seo/page-metadata";

export const generateMetadata = staticPageMetadata("/profile", "profileSettings", { noIndex: true });

export default function ProfilePage() {
    return (
        <Suspense fallback={null}>
            <SettingsView />
        </Suspense>
    );
}
