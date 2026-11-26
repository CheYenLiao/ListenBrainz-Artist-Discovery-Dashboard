# Project Starting Point

## Team and GitHub

| Team name | GitHub repository |
|---|---|
| Musician Digger | [anakinkailia/project](https://github.com/anakinkailia/project) |

## Selected project area

Emerging Artist Discovery

## Why our team is interested in it

Our team shares a common interest in music, streaming analytics, and technology. We are interested in using listener behavior to understand how streaming platforms help emerging artists gain exposure, as well as connecting listeners with artists they are most likely to enjoy and engage with.

## Candidate Vision A

An Editorial Lead at Spotify must decide which track to use when introducing each listener to an artist they have not previously heard (through discovery/recommended playlists), based on the track’s predicted likelihood of encouraging that listener to return and explore more of the artist’s discography.

## Candidate Vision B

The Artist & Fan Development Lead at Spotify must decide which listeners should receive exclusive merchandise offers and concert presale codes based on their artist-specific listening habits and predicted likelihood of redeeming the offer.

## Side-by-side candidate assessment

| Assessment | Vision A | Vision B |
|---|---|---|
| Evidence found so far | The teammate reports opening JSON and CSV files containing song information and popularity measurements from the [ListenBrainz data source](https://listenbrainz.org/data/). Listener-level histories and post-discovery outcomes have not yet been confirmed. | The same reported song information and popularity measurements may provide context, but the teammate identifies actual offer and redemption data as a missing requirement. Source: [ListenBrainz data](https://listenbrainz.org/data/). |
| Core-data fit | Partial (provisional): song information and popularity provide context, but predicting return listening requires confirmation of listener identifiers, timestamps, and listening histories. | Weak for redemption prediction (provisional): the supplied information does not confirm offer or redemption outcomes; a behavioral fan-affinity score would also require suitable listening histories. |
| Biggest risk | The accessible sample may not contain the listener-level sequences needed to identify first discovery and measure later engagement. | Listening affinity may not predict offer redemption, and actual offer and redemption data have not been confirmed. |

This assessment is a provisional synthesis of the teammate’s notes and the confirmed local extraction, not a completed validation of the dataset or either prediction task.

## Core data source we confirmed we can access

Source: ListenBrainz sample data, with MusicBrainz reference links supplied by the teammate (the PDF labels the source “MusicBrainz user data”).

- [ListenBrainz data](https://listenbrainz.org/data/)
- [MusicBrainz database downloads](https://musicbrainz.org/doc/MusicBrainz_Database/Download)
- [MusicBrainz data licenses](https://musicbrainz.org/doc/About/Data_License)
- [Canonical MusicBrainz data](https://musicbrainz.org/doc/Canonical_MusicBrainz_data)

What opened: We successfully opening JSON and CSV files containing basic song information and various popularity measurements. The local archive `listenbrainz-sample-dump-20250610-094311.tar.zst` was also successfully extracted into [`listenbrainz-sample-dump-20250610-094311/`](listenbrainz-sample-dump-20250610-094311/), containing 25 files across metadata, popularity, and Spark tables. Extraction confirms file access; listener-level histories and offer/redemption outcomes still need verification. Since the full load database can be extremely huge, we are going to use a randomly sampled version.

## Three questions we still need to resolve

1. What defines an artist as “emerging”? Do we need to divide the definition by genre?
2. What should count as successful post-discovery engagement: any later artist listening, listening to a different track, returning on another day, or exploring multiple tracks within a specific time window?
3. Which candidate vision should we pursue, given that Vision B would require actual offer and redemption data to predict purchasing behavior accurately, while listening data alone could support only a behavioral fan-affinity score, subject to confirming the necessary listener-level histories?

## Role-file progress
| Role file | Owner | Status |
|---|---|---|
| [`objectives.md`](../03-frame/objectives.md) | Alicia | Not started |
| [`alternatives.md`](../03-frame/alternatives.md) | Poom | Not started |
| [`data-fit.md`](../03-frame/data-fit.md) | Jordan | Not started |
| [`auxiliary.md`](../03-frame/auxiliary.md) | TBD | Not started |
| [`technical.md`](../03-frame/technical.md) | Anakin | Not started |
| [`objections.md`](../03-frame/objections.md) | TBD | Not started |

## Team check

- [ ] We added our team name and the correct private GitHub repository link.
- [x] We selected the area based first on genuine team interest.
- [x] A and B are distinct candidate Visions within the same area.
- [x] The candidate comparison uses verified evidence rather than unsupported claims.
- [x] At least one data source opened, or we recorded the access blocker.
- [x] We preserved three real questions instead of hiding uncertainty.
- [x] Every active role file has an owner and a current status.
- [x] Every teammate reviewed this provisional starting point.
