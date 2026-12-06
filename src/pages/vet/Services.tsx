import PageTitle from '../../components/ui/PageTitle';
import VetPricesCard from '../../components/vet/VetPricesCard';
import VetHoursCard from '../../components/vet/VetHoursCard';

/** Vet menu → My Services: the services this clinic offers, its own prices and its sedation fee. */
export default function VetServices() {
  return (
    <div className="max-w-lg mx-auto pb-10">
      <PageTitle title="My Services" subtitle="What you offer and what you charge. Owners see these when they book you." />
      <div className="px-4 space-y-4">
        <VetPricesCard />
        <VetHoursCard />
      </div>
    </div>
  );
}
