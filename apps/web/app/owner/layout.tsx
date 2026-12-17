import { RoleGate } from '@/components/guard';
export default function OwnerLayout({ children }: { children: React.ReactNode }) {
  return <RoleGate role="owner">{children}</RoleGate>;
}
