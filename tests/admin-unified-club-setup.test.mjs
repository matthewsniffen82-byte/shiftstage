import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
const ui=readFileSync(new URL('../app/admin/AdminClient.tsx',import.meta.url),'utf8');
const venue=ui.slice(ui.indexOf('function VenueManager('),ui.indexOf('\nfunction ',ui.indexOf('function VenueManager(')+1));
test('media, scoped deals and review have independent sections in the same club',()=>{
 const section = id => venue.split('...panel("' + id + '")')[1].split('...panel(')[0];
 assert.match(section('page'), /className="venue-page-media-admin"/);
 assert.match(section('overview'), /data-send-review/);
 assert.match(section('deals'), /opened && view.deals/);
 assert.match(section('deals'), /<AdminClubAgreement key=\{venueId\} venueId=\{venueId\}/);
 assert.doesNotMatch(venue,/ReferralFeeManager/);
 assert.match(venue,/<AdminClubDealManager scopedVenueId=\{venueId\}/);
 assert.doesNotMatch(venue, /<details|venue-commercial-setup/);
 const clubs=ui.slice(ui.indexOf('<section hidden={workspace !== "clubs"}'),ui.indexOf('{loadedWorkspaces.money ?'));
 assert.doesNotMatch(clubs,/<AdminClubDealManager/);
});
test('embedded editors lock club selection and filter its requests',()=>{
 assert.equal((ui.match(/useState\(recoveredDraft\?\.venueId \|\| scopedVenueId \|\| ""\)/g)||[]).length,1);
 assert.equal((ui.match(/disabled=\{isSaving \|\| Boolean\(scopedVenueId\)\}/g)||[]).length,1);
 assert.match(ui,/asText\(request.venueId\) === scopedVenueId/);

});
test('readiness uses the current saved deal and blocks unsaved commercial changes',()=>{
 assert.match(venue,/clubDeals.filter\(deal => deal.isActive === true\).map\(deal => asText\(deal.venueId\)\)/);
 assert.match(venue,/complete: dealVenues.has\(asText\(item.id\)\)/);
 assert.doesNotMatch(venue,/Signed referral fee agreement/);
 assert.doesNotMatch(venue,/Number\(venue.active_deal_count/);
 assert.match(venue,/commercialBusy \|\| commercialDirty \|\| unsavedByVenue\[venueId\]/);
 assert.match(ui,/setIsDirty\(false\);\s+onClubDealsChange\(data.clubDeals \|\| \[\]\)/);

});
