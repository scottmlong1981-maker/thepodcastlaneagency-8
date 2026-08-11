import Seo from '../components/Seo';
import PageHero from '../components/PageHero';
import ClientCard from '../components/ClientCard';
import { clients } from '../data/clients';
import { clientsLive } from '../data/clients-live';
import { SITE_URL, SITE_NAME } from '../config';

const schema = {
  '@context': 'https://schema.org',
  '@type': 'ItemList',
  name: `${SITE_NAME} featured podcasts`,
  numberOfItems: clients.length,
  itemListElement: clients.map((client, index) => ({
    '@type': 'ListItem',
    position: index + 1,
    name: client.name,
    ...(client.youtube ? { url: client.youtube } : {}),
  })),
};

export default function FeaturedClients() {
  return (
    <main id="main">
      <Seo
        title="Featured Podcasts"
        description="Podcasts produced and supported by The Podcast Lane, covering aging and caregiving, business leadership, faith and marriage, retail strategy, and Arizona community stories."
        path="/featured-clients"
        jsonLd={schema}
      />

      <PageHero
        eyebrow="The shows we help make"
        title="Featured Podcasts"
        lede="Shows we produce and support. Every one of them is worth a listen."
      />

      <div className="shell featured-clients__list">
        {clients.map((client) => (
          <ClientCard key={client.id} client={client} live={clientsLive[client.id]} />
        ))}
      </div>

    </main>
  );
}
