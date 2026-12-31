import { Workbench } from "@/components/workbench";
import { SAMPLES } from "@/orchestrator/samples";

export default function Home() {
  return (
    <>
      <h1 className="sr-only">Check your policy for loopholes</h1>
      <Workbench samples={SAMPLES} />
    </>
  );
}
