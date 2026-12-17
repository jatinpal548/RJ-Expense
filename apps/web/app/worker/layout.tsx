import { RoleGate } from '@/components/guard';
export default function WorkerLayout({ children }: { children: React.ReactNode }) {
  return <RoleGate role="worker">{children}</RoleGate>;
}
