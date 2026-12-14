const { withEntitlementsPlist } = require('expo/config-plugins');

module.exports = function withLocalReminderNotifications(config) {
  return withEntitlementsPlist(config, result => {
    // The SDK 54 notifications plugin adds APNs automatically. This app schedules local alerts only.
    delete result.modResults['aps-environment'];
    return result;
  });
};
