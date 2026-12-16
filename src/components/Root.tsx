import { AppShell } from '../ui/components/AppShell';

interface RootProps {
  dbName?: string;
}

export const Root = ({ dbName }: RootProps) => {
  return <AppShell dbName={dbName} />;
};
