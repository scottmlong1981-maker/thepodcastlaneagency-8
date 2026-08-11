import { useState } from 'react';
import VideoEmbed from './VideoEmbed';
import { formatDate } from '../utils';

const monogram = (name) =>
  name
    .replace(/^(The|A)\s+/i, '')
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();

/** Channel avatar, falling back to initials if the image is missing or blocked. */
function Avatar({ name, src }) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <span className="client__avatar client__avatar--fallback" aria-hidden="true">
        {monogram(name)}
      </span>
    );
  }

  return (
    <img
      className="client__avatar"
      src={src}
      alt=""
      width="72"
      height="72"
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}

export default function ClientCard({ client, live }) {
  const { name, youtube, description, apple, spotify, spotifyScope } = client;
  const spotifyIsEpisode = spotifyScope === 'episode';
  const latest = live?.latest;

  const platforms = [
    youtube && { label: 'YouTube', href: youtube },
    apple && { label: 'Apple Podcasts', href: apple },
    spotify && {
      label: spotifyIsEpisode ? 'Spotify episode' : 'Spotify',
      href: spotify,
      // Say what the link actually opens rather than implying the full show.
      aria: spotifyIsEpisode
        ? `Listen to an episode of ${name} on Spotify, opens in a new tab`
        : `${name} on Spotify, opens in a new tab`,
    },
  ].filter(Boolean);

  return (
    <article className="client">
      <div className="client__main">
        <div className="client__identity">
          <Avatar name={name} src={live?.avatar} />
          <h2 className="client__name">
            {youtube ? (
              <a href={youtube} target="_blank" rel="noopener noreferrer">
                {name}
              </a>
            ) : (
              name
            )}
          </h2>
        </div>

        {description && <p className="client__description">{description}</p>}

        {platforms.length > 0 && (
          <ul className="client__links">
            {platforms.map((platform) => (
              <li key={platform.label}>
                <a
                  className="textlink"
                  href={platform.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={platform.aria || `${name} on ${platform.label}, opens in a new tab`}
                >
                  {platform.label}
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>

      {latest && (
        <div className="client__latest">
          <p className="eyebrow" style={{ marginBottom: '0.75rem' }}>Latest episode</p>
          <VideoEmbed id={latest.id} title={latest.title} thumbnail={latest.thumbnail} />
          <h3 className="client__episode-title">{latest.title}</h3>
          {latest.publishedAt && <p className="meta">{formatDate(latest.publishedAt)}</p>}
          <div className="btn-row" style={{ marginTop: '1rem' }}>
            <a className="btn" href={latest.url} target="_blank" rel="noopener noreferrer">
              Watch on YouTube
            </a>
          </div>
        </div>
      )}
    </article>
  );
}
