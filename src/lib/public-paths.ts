export function isPublicPath(pathname: string): boolean {
  return (
    pathname === "/login" || pathname.startsWith("/login/") || pathname.startsWith("/auth/") ||
    // Invite links open signed out. The page itself reveals only the group's name, type and size.
    pathname.startsWith("/invite/")
  );
}
