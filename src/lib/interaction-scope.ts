// Dialers, mail apps and pickers can return after sign-out, a workspace move,
// or signing back into the same account. Capture the identity at the tap.
export function captureInteractionScope(scope: {
  activeUserIdRef: { current: string }; activeOrgIdRef: { current: string }; authGenerationRef: { current: number };
}): () => boolean {
  const user = scope.activeUserIdRef.current, org = scope.activeOrgIdRef.current, generation = scope.authGenerationRef.current;
  return () => !!user && user === scope.activeUserIdRef.current && org === scope.activeOrgIdRef.current && generation === scope.authGenerationRef.current;
}
