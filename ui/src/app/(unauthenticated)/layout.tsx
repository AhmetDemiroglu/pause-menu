import { AuthStage } from "./_components/auth-stage";
import { GoogleOAuthBoundary } from "./_components/google-oauth-boundary";

export default function UnauthenticatedLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <AuthStage>
      <GoogleOAuthBoundary>{children}</GoogleOAuthBoundary>
    </AuthStage>
  );
}
