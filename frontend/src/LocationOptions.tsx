import type { Bootstrap } from './types';

export function LocationOptions({ boot, selected = '', placeholder = 'انتخاب محل' }: {
 boot: Pick<Bootstrap, 'locations' | 'locationAreas'>;
 selected?: string;
 placeholder?: string;
}) {
 const scope = new Map(boot.locationAreas?.map(area => [area.name, area.scope]));
 const onsite = boot.locations.filter(name => scope.get(name) !== 'offsite');
 const offsite = boot.locations.filter(name => scope.get(name) === 'offsite');
 const showPrevious = selected && !boot.locations.includes(selected);
 return <>
  <option value="">{placeholder}</option>
  {showPrevious && <option value={selected}>{selected} · محل ثبت‌شدهٔ قبلی</option>}
  {onsite.length > 0 && <optgroup label="داخل شرکت">{onsite.map(name => <option key={name} value={name}>{name}</option>)}</optgroup>}
  {offsite.length > 0 && <optgroup label="خارج شرکت">{offsite.map(name => <option key={name} value={name}>{name}</option>)}</optgroup>}
 </>;
}
