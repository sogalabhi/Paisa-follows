import { Skeleton, SkeletonPage } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <SkeletonPage className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-5 py-10">
      <Skeleton className="h-4 w-24" />
      <Skeleton className="mt-3 h-7 w-4/5" />
      <Skeleton className="mt-1.5 h-7 w-2/5" />
      <Skeleton className="mt-3 h-5 w-3/4" />
      <Skeleton className="mt-8 h-11 w-full rounded-md" />
    </SkeletonPage>
  );
}
