import { Suspense } from "react";

import { createClient } from "@/lib/supabase/server";

async function InstrumentList() {
  const supabase = await createClient();
  const { data: instruments } = await supabase.from("instruments").select();

  return (
    <pre className="text-xs font-mono p-3 rounded border max-h-64 overflow-auto">
      {JSON.stringify(instruments, null, 2)}
    </pre>
  );
}

export default function Instruments() {
  return (
    <div className="flex-1 w-full flex flex-col gap-4 p-8">
      <h1 className="font-bold text-2xl">Instruments</h1>
      <p className="text-sm text-foreground/60">
        Rows read from the <code>public.instruments</code> table in Supabase.
      </p>
      <Suspense fallback={<p className="text-sm">Loading instruments…</p>}>
        <InstrumentList />
      </Suspense>
    </div>
  );
}
