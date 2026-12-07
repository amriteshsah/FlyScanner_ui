import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, BriefcaseBusiness, Check, Clock3, Heart, Luggage, MapPin, Plane, ShieldCheck, Users } from 'lucide-react';
import { Link, useParams, useSearchParams } from 'react-router';
import SiteHeader from '../../../components/layout/SiteHeader';
import { type Airport, type FlightResult, getAirportCatalog } from '../../flight-search/services/mockFlightApi';
import { createAffiliateClick, getAffiliateRedirectHref, getFlightSearchSource, getOfferAffiliatePartners, getFlightOffer, searchFlightResults, type AffiliatePartnerOption } from '../../flight-search/services/flightSearchApi';
import { cabinLabel, createFlightSearchQuery, formatTravelDate, parseFlightSearchParams } from '../../flight-search/utils/searchQuery';
import { getSavedFlightsFromApi, removeSavedFlightFromApi, saveFlightToApi, type SavedFlightRecord } from '../../account/services/authApi';

const money = (value: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(value);

export default function FlightDetailsPage() {
  const { offerId } = useParams();
  const [searchParams] = useSearchParams();
  const queryKey = searchParams.toString();
  const criteria = useMemo(() => parseFlightSearchParams(new URLSearchParams(queryKey)), [queryKey]);
  const searchSource = getFlightSearchSource(searchParams);
  const [flight, setFlight] = useState<FlightResult | null>(null);
  const [airports, setAirports] = useState<Airport[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');
  const [savedFlights, setSavedFlights] = useState<SavedFlightRecord[]>([]);
  const [saving, setSaving] = useState(false);
  const [partners, setPartners] = useState<AffiliatePartnerOption[]>([]);
  const [partnersLoading, setPartnersLoading] = useState(false);
  const [redirectingPartner, setRedirectingPartner] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getSavedFlightsFromApi().then((items) => {
      if (active) setSavedFlights(items);
    }).catch(() => {
      if (active) setSavedFlights([]);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    if (!criteria) {
      setLoading(false);
      return () => controller.abort();
    }
    setLoading(true);
    Promise.all([
      (searchSource === 'backend' && offerId
        ? getFlightOffer(offerId, controller.signal).then((offer) => ({
            offers: [offer], status: 'SUCCESS' as const, providerStatuses: [],
            disclaimer: 'Persisted offer snapshot. Recheck current price and availability with the partner.',
          }))
        : searchFlightResults(criteria, controller.signal, searchSource)),
      getAirportCatalog(controller.signal),
    ])
      .then(async ([searchResult, airportData]) => {
        const selectedFlight = searchSource === 'backend'
          ? searchResult.offers[0] ?? null
          : searchResult.offers.find((item) => String(item.id) === offerId) ?? null;
        setFlight(selectedFlight);
        setAirports(airportData);
        if (selectedFlight?.offerToken && searchSource === 'backend') {
          setPartnersLoading(true);
          try {
            const partnerOptions = await getOfferAffiliatePartners(selectedFlight.offerToken, controller.signal);
            if (!controller.signal.aborted) setPartners(partnerOptions);
          } catch (reason) {
            if (!controller.signal.aborted && reason instanceof Error && reason.name !== 'AbortError') {
              setPartners([]);
              setNotice('Partner destinations are temporarily unavailable. You can still review the Sabre offer.');
            }
          } finally {
            if (!controller.signal.aborted) setPartnersLoading(false);
          }
        } else {
          setPartners([]);
        }
      })
      .catch((reason: unknown) => {
        if (reason instanceof Error && reason.name !== 'AbortError') {
          setNotice(reason.message || 'Could not load this flight offer. Please return to the results.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [queryKey, offerId, searchSource]);

  const origin = airports.find((airport) => airport.code === criteria?.originCode);
  const destination = airports.find((airport) => airport.code === criteria?.destinationCode);
  const sourceParam = searchParams.get('source');
  const resultQuery = criteria
    ? createFlightSearchQuery(criteria) + (sourceParam ? '&source=' + encodeURIComponent(sourceParam) : '')
    : '';

  async function continueToPartner(partner: AffiliatePartnerOption) {
    if (!flight?.offerToken) {
      setNotice('Partner redirects are available for live backend offers only.');
      return;
    }
    setRedirectingPartner(partner.partnerCode);
    try {
      const click = await createAffiliateClick(flight.offerToken, partner.partnerCode);
      window.location.assign(getAffiliateRedirectHref(click.redirectUrl));
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : 'Could not open this partner. Please try again.');
      setRedirectingPartner(null);
    }
  }

  async function toggleSaved() {
    if (!flight) return;
    if (!flight.offerToken) {
      setNotice('This sample offer cannot be saved. Run a backend flight search to save a real offer snapshot.');
      return;
    }
    setSaving(true);
    try {
      const existing = savedFlights.find((item) => item.offerToken === flight.offerToken);
      if (existing) {
        await removeSavedFlightFromApi(existing.id);
        setSavedFlights((current) => current.filter((item) => item.id !== existing.id));
        setNotice('Flight removed from your saved flights.');
      } else {
        const savedFlight = await saveFlightToApi(flight.offerToken);
        setSavedFlights((current) => [savedFlight, ...current.filter((item) => item.offerToken !== flight.offerToken)]);
        setNotice('Flight saved to your FlyScanner account.');
      }
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : 'Unable to save this flight. Please sign in and retry.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page-shell detail-page-shell">
      <SiteHeader onAction={setNotice} />
      <main className="detail-page-main">
        <Link className="back-link" to={criteria ? '/flights/search?' + resultQuery : '/'}><ArrowLeft size={16} /> Back to flight results</Link>

        {loading && <div className="loading-state" role="status"><span className="loading-spinner" /> Loading flight details…</div>}
        {!loading && !flight && (
          <div className="empty-state detail-empty">
            <h1>Flight offer not found</h1>
            <p>This sample offer may no longer match the search details in the link.</p>
            <Link to={criteria ? '/flights/search?' + resultQuery : '/'}>Return to flight results</Link>
          </div>
        )}

        {!loading && flight && criteria && (
          <>
            <section className="detail-heading">
              <div>
                <div className="eyebrow">FLIGHT DETAILS</div>
                <h1>{origin?.city ?? flight.from} <span>→</span> {destination?.city ?? flight.to}</h1>
                <p>{formatTravelDate(criteria.departureDate)}{criteria.returnDate ? ' · Return ' + formatTravelDate(criteria.returnDate) : ' · One way'} · {criteria.adults} {criteria.adults === 1 ? 'traveller' : 'travellers'} · {cabinLabel(criteria.cabinClass)}</p>
              </div>
              <div className="detail-heading-actions">
                <button type="button" className={flight && savedFlights.some((item) => item.offerToken === flight.offerToken) ? 'detail-save-button saved' : 'detail-save-button'} onClick={() => void toggleSaved()} disabled={saving} aria-pressed={Boolean(flight && savedFlights.some((item) => item.offerToken === flight.offerToken))}>
                  <Heart size={16} fill={flight && savedFlights.some((item) => item.offerToken === flight.offerToken) ? 'currentColor' : 'none'} />
                  {flight && savedFlights.some((item) => item.offerToken === flight.offerToken) ? 'Saved' : 'Save flight'}
                </button>
                <span className="detail-demo-tag"><ShieldCheck size={15} /> Sample offer</span>
              </div>
            </section>

            <div className="detail-layout">
              <section className="detail-main-column">
                <article className="detail-card">
                  <div className="detail-card-heading"><div><span className="eyebrow">YOUR OUTBOUND JOURNEY</span><h2>Flight itinerary</h2></div><span className="detail-date">{formatTravelDate(criteria.departureDate)}</span></div>
                  <div className="detail-airline">
                    <div className="airline-logo detail-airline-logo">{flight.airlineCode}</div>
                    <div><strong>{flight.airline}</strong><small>{flight.code} · {cabinLabel(criteria.cabinClass)}</small></div>
                    <span className="detail-fare-type">{flight.fareType === 'ROUND_TRIP' ? 'Round trip estimate' : 'One way'}</span>
                  </div>
                  <div className="detail-itinerary">
                    <div className="detail-time-block"><strong>{flight.depart}</strong><span>{origin?.city ?? flight.from} ({flight.from})</span><small>{origin?.airportName ?? 'Departure airport'}</small></div>
                    <div className="detail-timeline"><span className="timeline-dot" /><div className="timeline-line" /><Plane size={17} /><small><Clock3 size={13} /> {flight.duration}</small><span className="timeline-dot timeline-dot-end" /></div>
                    <div className="detail-time-block detail-arrival"><strong>{flight.arrive}</strong><span>{destination?.city ?? flight.to} ({flight.to})</span><small>{destination?.airportName ?? 'Arrival airport'}</small></div>
                  </div>
                  <div className="detail-stop-info">{flight.stops === 0 ? <Check size={15} /> : <MapPin size={15} />}{flight.stops === 0 ? 'Non-stop flight' : flight.stopDetail ?? flight.stops + ' stop'} <span>·</span> {flight.duration}</div>
                </article>

                <article className="detail-card">
                  <div className="detail-card-heading"><div><span className="eyebrow">WHAT'S INCLUDED</span><h2>Baggage & passenger details</h2></div></div>
                  <div className="detail-inclusions">
                    <div><Luggage size={19} /><span><strong>Checked baggage</strong><small>{flight.baggage}</small></span></div>
                    <div><BriefcaseBusiness size={19} /><span><strong>Cabin baggage</strong><small>One cabin bag · confirm with provider</small></span></div>
                    <div><Users size={19} /><span><strong>Passengers</strong><small>{criteria.adults} adult {criteria.adults === 1 ? 'traveller' : 'travellers'}</small></span></div>
                  </div>
                </article>

                {criteria.returnDate && (
                  <article className="detail-card return-estimate-card">
                    <div className="detail-card-heading"><div><span className="eyebrow">RETURN JOURNEY</span><h2>Return itinerary</h2></div><span className="detail-date">{formatTravelDate(criteria.returnDate)}</span></div>
                    {flight.journeys?.[1] ? (
                      <div className="return-journey-summary">
                        <strong>{flight.journeys[1].origin} → {flight.journeys[1].destination}</strong>
                        <p>{flight.journeys[1].depart} – {flight.journeys[1].arrive} · {flight.journeys[1].duration} · {flight.journeys[1].stops === 0 ? 'Non-stop' : flight.journeys[1].stops + ' stop(s)'}</p>
                        {flight.journeys[1].stopDetail && <small>Connection: {flight.journeys[1].stopDetail}</small>}
                      </div>
                    ) : <p>The search response did not include a separate return itinerary.</p>}
                  </article>
                )}
              </section>

              <aside className="detail-price-column">
                <article className="detail-price-card">
                  <span className="eyebrow">PRICE SUMMARY</span>
                  <h2>{money(flight.price)}</h2>
                  <p>Total indicative fare for {criteria.adults} {criteria.adults === 1 ? 'traveller' : 'travellers'}</p>
                  <div className="price-breakdown">
                    <div className="price-total"><span>{criteria.returnDate ? 'Combined round-trip fare' : 'Total fare'}</span><strong>{money(flight.price)}</strong></div>
                  </div>
                  <div className="affiliate-partners" aria-label="Airline and OTA booking destinations">
                    <div className="affiliate-partners-heading">
                      <strong>Continue with a partner</strong>
                      <small>Choose an airline or travel agency to check its current fare.</small>
                    </div>
                    {partnersLoading && <p role="status">Loading airline and OTA destinations…</p>}
                    {!partnersLoading && partners.length === 0 && <p className="price-note">No approved partner destinations are available for this offer yet.</p>}
                    {partners.map((partner) => (
                      <button
                        className="provider-button affiliate-partner-button"
                        type="button"
                        key={partner.partnerCode}
                        disabled={redirectingPartner !== null}
                        onClick={() => void continueToPartner(partner)}
                      >
                        <span className="affiliate-partner-copy">
                          <strong>{partner.partnerName}</strong>
                          <small>{partner.partnerType === 'AIRLINE' ? 'Airline' : 'OTA'} · {partner.linkType === 'AFFILIATE_DEEP_LINK' ? 'Affiliate link' : 'Partner search page'}</small>
                        </span>
                        {redirectingPartner === partner.partnerCode ? 'Opening…' : <ArrowRight size={18} />}
                      </button>
                    ))}
                  </div>
                  <small className="price-note">No booking or payment is made by FlyScanner. Recheck the fare, baggage and rules on the partner website.</small>
                </article>
                <div className="detail-security-note"><ShieldCheck size={17} /><span><strong>Compare with confidence</strong><small>Always recheck the final fare, baggage and rules with the airline or travel provider.</small></span></div>
              </aside>
            </div>
          </>
        )}
      </main>
      {flight && !loading && <div className="mobile-provider-bar"><div><small>Estimated total</small><strong>{money(flight.price)}</strong></div><span>{partners.length} partner option{partners.length === 1 ? '' : 's'} below</span></div>}
      <div className={notice ? 'toast visible' : 'toast'} role="status" aria-live="polite"><span>{notice}</span><button type="button" onClick={() => setNotice('')} aria-label="Dismiss message">×</button></div>
    </div>
  );
}
