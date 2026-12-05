import { APP } from "@/config/app";

export function Brand() {
  return (
    <header className="bg-background flex h-14 items-center border-b px-5 sm:px-10">
      <p className="flex items-center gap-2 text-base font-semibold tracking-tight">
        <span aria-hidden className="bg-primary size-2.5 rounded-full" />
        {APP.name}
      </p>
    </header>
  );
}
