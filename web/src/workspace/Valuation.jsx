// Property valuation: what the AI valuation model in AL-Core (POST /api/v1/valuations) expects a home to
// sell for, and how the asking price compares. Nothing is saved.
import React, {useState} from 'react';
import {AlertTriangle, BarChart3, Building2, Calculator, CircleCheckBig, Home, Tag} from 'lucide-react';
import {requestValuation} from '../api.js';
import {Card, Hero, MetricCard, euro} from '../ui.jsx';
import {BER_RATINGS, COUNTIES, PROPERTY_TYPES, gapLabel, priceVerdict, valuationErrorMessage, valuationRequest} from './workspace.js';

const EMPTY_FORM = {county: '', propertyType: '', floorArea: '', bedrooms: '', bathrooms: '', ber: '', askingPrice: ''};

function Result({property, valuation}) {
  const {estimate, range, comparison, disclaimer} = valuation;
  const {county, propertyType, floorAreaM2, bedrooms, bathrooms, ber} = property;
  const VerdictIcon = comparison?.overvalued ? AlertTriangle : CircleCheckBig;
  return <>
    <div className="four-col-grid sample-metrics valuation-metrics">
      <MetricCard icon={Home} label="Estimated value" value={euro(estimate)} delta={`About ${euro(estimate / floorAreaM2)} per m²`}/>
      <MetricCard icon={BarChart3} label="Likely range" value={`${euro(range.low)} – ${euro(range.high)}`} delta="The model’s average error in both directions"/>
      <MetricCard icon={Tag} label="Asking price" value={comparison ? euro(comparison.askingPrice) : 'Not given'} delta={comparison ? gapLabel(comparison.gapPercent) : 'Add it to see how it compares'}/>
    </div>
    <Card title={`${bedrooms}-bed ${propertyType}, ${county}`} icon={Building2}>
      <p className="sample-muted">{floorAreaM2} m² · {bathrooms} bathroom{bathrooms === 1 ? '' : 's'} · BER {ber || 'unknown'}</p>
      {comparison && <div className="recommendation"><VerdictIcon/><div><span className="eyebrow">Asking price</span><h3>{priceVerdict(comparison)}</h3>
        <p>{euro(comparison.askingPrice)} is {gapLabel(comparison.gapPercent)} of {euro(estimate)}.</p></div></div>}
      <p className="sample-muted audit-footnote">{disclaimer} The model knows the county, not the exact address.</p>
    </Card>
  </>;
}

export function Valuation() {
  const [form, setForm] = useState(EMPTY_FORM);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null); // {property: what was sent, valuation: AL-Core's answer}
  const field = name => ({name, value: form[name], onChange: event => setForm({...form, [name]: event.target.value})});
  const options = values => values.map(value => <option key={value}>{value}</option>);

  async function estimate(event) {
    event.preventDefault();
    const {body: property, error: problem} = valuationRequest(form);
    if (problem) { setError(problem); return; }
    setBusy(true); setError('');
    try {
      setResult({property, valuation: await requestValuation(property)});
    } catch (failure) {
      setError(valuationErrorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return <>
    <Hero eyebrow="Valuation" title="Property Valuation" subtitle="Estimate what a home would sell for, and check an asking price against it." compact/>
    <div role="status" className="visually-hidden">{result ? `Estimated value: ${euro(result.valuation.estimate)}.` : ''}</div>
    <Card title="Property details" icon={Building2}>
      <form className="control-grid valuation-form" onSubmit={estimate} noValidate>
        <label>County<select {...field('county')}><option value="">Select...</option>{options(COUNTIES)}</select></label>
        <label>Property type<select {...field('propertyType')}><option value="">Select...</option>{options(PROPERTY_TYPES)}</select></label>
        <label>Floor area (m²)<input type="number" min="20" max="600" placeholder="e.g. 110" {...field('floorArea')}/></label>
        <label>BER rating<select {...field('ber')}><option value="">Unknown or exempt</option>{options(BER_RATINGS)}</select></label>
        <label>Bedrooms<input type="number" min="1" max="10" placeholder="e.g. 3" {...field('bedrooms')}/></label>
        <label>Bathrooms<input type="number" min="0" max="10" placeholder="e.g. 2" {...field('bathrooms')}/></label>
        <label>Asking price in € (optional)<input inputMode="numeric" placeholder="e.g. 350,000" {...field('askingPrice')}/></label>
        <button type="submit" className="primary" disabled={busy}><Calculator size={17}/>{busy ? 'Estimating...' : 'Estimate the value'}</button>
      </form>
      {error && <p className="auth-error" role="alert">{error}</p>}
    </Card>
    {result ? <Result {...result}/> : <Card><p className="sample-muted">Fill in the details to get an estimate. It is for guidance only and is not saved.</p></Card>}
  </>;
}
