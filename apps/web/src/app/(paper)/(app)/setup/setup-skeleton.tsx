import { Skeleton } from "@/components/ui";

/** The rail and a step while setup loads. */
export function SetupSkeleton() {
  return (
    <div aria-busy className="mx-auto flex w-full max-w-[1120px] gap-10 px-4 pt-6 pb-16 max-md:flex-col md:px-8">
      <span className="sr-only">Loading</span>
      <Skeleton className="h-48 w-60 shrink-0 rounded-lg max-md:w-full" />
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <Skeleton className="h-10 w-72 rounded-md" />
        <Skeleton className="h-72 w-full rounded-lg" />
      </div>
    </div>
  );
}
