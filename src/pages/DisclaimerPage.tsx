import TopBar from '@/components/TopBar';
import DesktopLayout from '@/components/DesktopLayout';
import { DisclaimerPage as DisclaimerContent } from '@/components/DisclaimerBanner';

export default function DisclaimerPage() {
  return (
    <DesktopLayout>
      <div className="flex flex-col h-[100dvh] overflow-hidden bg-background">
        <div className="md:hidden">
          <TopBar />
        </div>
        <div className="flex-1 overflow-y-auto pb-[calc(6rem+env(safe-area-inset-bottom))]">
          <DisclaimerContent />
        </div>
      </div>
    </DesktopLayout>
  );
}
