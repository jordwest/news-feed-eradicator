# Changelog

## [Unreleased]

## [3.1.0] - 2026-12-16

- Delay showing the feed when navigating to another page, resolves issues with eg. YouTube flashing content
- Basic mobile support: responsive options page + hold to snooze button works on touchscreens
- Sitelists are now [in a separate repo](https://github.com/jordwest/news-feed-eradicator-lists)
- Experimental sitelist updates between releases, triggered manually via **About -> Show debug info -> Update sitelist**. Automatic updates coming in a followup release.
- Load custom sitelists via the debug tab (About -> Show debug info)
- Faster options page snooze button loading on Firefox 
- Clear out old `sync` storage from 2.x releases, data has been migrated to `local` in 3.0

## [3.0.6] - 2026-11-12

- Preserve paragraph breaks in quotes (thanks @ryanphillips919)
- Substack: block feed on Explore page (thanks @saahityaedams)
- Reddit: block /news (thanks @mattcarrollnz)
- LinkedIn: fix new feed tabs (@alexetcetc)
- Facebook: home.php (@Quibylix) and m.facebook.com (@benwiley4000)

## [3.0.5] - 2026-07-16

- Fix security error from sitelist.json fetch in content script (thanks @argothiel)
- Fix typos in Charlie Chaplin's name in quote.ts (thanks @j4nw)
- LinkedIn: fix news sidebar removal
- Instagram: block explore page recommendations (thanks @shr0mi)
- X: Remove News and Trending (thanks @niinpatel)
- X: Fix prompt overlap
- X: Block posts on Posts For You section of Explore tab (thanks @kpeluso)
- YouTube: Remove notifications and subscriptions (thanks @ftmateus)

## [3.0.0]

- Complete rewrite of the codebase
- License change to AGPL v3 from MIT

## [2.2.7] - 2024-06-09

- Fix x.com

## [2.2.6] - 2024-03-02

- Fix new Reddit
- Fix non-English Twitter/X and prepare for redirect to x.com

## [2.2.5] - 2023-05-09

- [Fix Facebook for languages other than English (thanks @nzawirski)](https://github.com/jordwest/news-feed-eradicator/pull/256)
- [Fix GitHub home (thanks @Khanaru220)](https://github.com/jordwest/news-feed-eradicator/pull/251)
- [Fix logged out Twitter feed (thanks @weeksling)](https://github.com/jordwest/news-feed-eradicator/pull/263)

## [2.2.4] - 2022-11-15

- [Fixed Facebook (thanks @nzawirski)](https://github.com/jordwest/news-feed-eradicator/pull/244)
- Fixed Hacker News

## [2.2.3] - 2022-09-27

### Fixed

- Fixed Facebook
- Fixed Twitter
- Reverted change that made YouTube related vids appears

## [2.2.2] - 2022-07-29

### Fixed

- Fixed instagram

## [2.2.1] - 2021-06-05

### Added

- [Instagram support by @ryanmonro](https://github.com/jordwest/news-feed-eradicator/pull/105)

### Fixed

- LinkedIn

## [2.2.0] - 2021-01-25

### Added

- YouTube support
- [LinkedIn support by @viswanathgs](https://github.com/jordwest/news-feed-eradicator/pull/101)

### Fixed

- Also blocks feed
  on `facebook.com/home.php` [(thanks @hannoeru)](https://github.com/jordwest/news-feed-eradicator/pull/109)
- Ekhart Tolle is Eckhart Tolle

## [2.1.0] - 2020-10-21

### Added

- [Reddit support by @kessido](https://github.com/jordwest/news-feed-eradicator/pull/98)
- [Hacker News support by @rjshade](https://github.com/jordwest/news-feed-eradicator/pull/97)

### Fixed

- Fixed Twitter feed showing up when first visiting Twitter directly (#99)
