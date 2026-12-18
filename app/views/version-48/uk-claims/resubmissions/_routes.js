// External dependencies
const express = require('express');
const router = express.Router();
const bodyParser = require('body-parser');

router.use(bodyParser.json()); // to support JSON bodies
router.use(bodyParser.urlencoded({ extended: true })); // to support URL-encoded bodies

// Average cost claims //


router.get([/claim-history/], function (req, res) {

  const conversionHistory =
    req.session.data['s110-conversion-history'] || [];

  res.render(
    'version-48/uk-claims/resubmissions/claim-history',
    {
      conversionHistory
    }
  );

});


// Average Cost Resubmissions //

// Set invoice month values per person (used for claim-summary totals)
const invoiceMonths = {
  'Jane': 0,
  'John': 4,
};

// Helper to check if all invoices have a status set
function allInvoicesHaveStatus(statuses, expectedCount) {
  return Object.keys(statuses).length === expectedCount &&
         Object.values(statuses).every(status => status !== '');
}

// Calculate the Average Cost claim running total
function calculateAverageCostClaimRunningTotal(data) {

  const originalInvoiceCount = 50;
  const originalMonthsClaimed = 500;
  const existingWithdrawnMonths = 6;

  const invoiceStatuses =
    data.averageCostInvoiceStatuses || {};

  const invoiceDetails =
    data.averageCostCreditedInvoiceDetails || {};

  const contestationDetails =
    data.averageCostContestationDetails || {};

  let invoicesCredited = 0;
  let grossMonthsCredited = 0;
  let acceptedContestedMonths = 0;
  let netMonthsCredited = 0;

  Object.keys(invoiceStatuses).forEach(invoiceId => {

    if (invoiceStatuses[invoiceId] !== 'Credited') {
      return;
    }

    const details = invoiceDetails[invoiceId] || {};
    const contestation = contestationDetails[invoiceId] || {};

    let monthsCredited = 0;

    const partialCredit = String(
      details['partially-credit-invoice'] || ''
    ).trim().toLowerCase();

    if (partialCredit === 'yes') {

      monthsCredited = Number(
        details['total-number-of-months-to-credit']
      ) || 0;

    } else {

      const invoice = averageCostInvoiceRecords.find(
        item => String(item.invoiceId) === String(invoiceId)
      );

      monthsCredited = invoice
        ? Number(invoice.currentMonths) || 0
        : 0;
    }

    const acceptedMonths =
      contestation.decision === 'Accepted'
        ? Number(contestation.contestedMonths) || 0
        : 0;

    const netMonths = Math.max(
      0,
      monthsCredited - acceptedMonths
    );

    if (netMonths > 0) {
      invoicesCredited++;
    }

    grossMonthsCredited += monthsCredited;
    acceptedContestedMonths += acceptedMonths;
    netMonthsCredited += netMonths;

  });

  return {
    originalInvoiceCount,
    originalMonthsClaimed,
    existingWithdrawnMonths,
    invoicesCredited,
    grossMonthsCredited,
    acceptedContestedMonths,
    totalMonthsCredited: netMonthsCredited,

    remainingInvoiceCount: Math.max(
      0,
      originalInvoiceCount - invoicesCredited
    ),

    remainingMonths: Math.max(
      0,
      originalMonthsClaimed -
      existingWithdrawnMonths -
      netMonthsCredited
    )
  };
}

// View Average Cost claim summary
router.get([/claim-summary/], function(req, res) {

  const data = req.session.data;

  const runningTotal =
    calculateAverageCostClaimRunningTotal(data);

  res.render('version-48/uk-claims/resubmissions/claim-summary', {
    data: data,
    runningTotal: runningTotal
  });

});

router.get([/resubmission-summary/], function(req, res) {
  const data = req.session.data;

  // === Status calculation logic
  const statuses = data.invoiceStatuses || {};
  const invoiceList = ['Jane', 'John'];

  const allReviewed = Object.keys(statuses).length === invoiceList.length &&
                      Object.values(statuses).every(status => status !== '');

  const statusPriority = [
    'invoices-added-to-resub',
    'documents-to-be-generated',
    'ready-to-send',
    'resubmission-sent-to-dh',
    'resubmission-completed'
  ];

  let currentStatus = data.resubStatus || '';
  let currentIndex = statusPriority.indexOf(currentStatus);

  if (!currentStatus || currentStatus === 'invoices-added-to-resub') {
    currentStatus = allReviewed ? 'documents-to-be-generated' : 'invoices-added-to-resub';
    currentIndex = statusPriority.indexOf(currentStatus);
  }

  const dhDate = data['date-resubmission-uploaded-to-dh-exchange'];
  const msDate = data['date-resubmission-sent-to-ms'];

  if (dhDate && msDate) {
    const completedIndex = statusPriority.indexOf('resubmission-completed');
    if (completedIndex > currentIndex) {
      currentStatus = 'resubmission-completed';
      currentIndex = completedIndex;
    }
  } else if (dhDate) {
    const dhIndex = statusPriority.indexOf('resubmission-sent-to-dh');
    if (dhIndex > currentIndex) {
      currentStatus = 'resubmission-sent-to-dh';
      currentIndex = dhIndex;
    }
  }

  if (allReviewed) {
    const reviewedIndex = statusPriority.indexOf('documents-to-be-generated');
    if (reviewedIndex > currentIndex) {
      currentStatus = 'documents-to-be-generated';
    }
  }

  data.resubStatus = currentStatus;

  // === Summary value calculation logic
  const invoiceMonthSplits = data.invoiceMonthSplits || {};
  let maintainedInvoices = 0;
  let withdrawnInvoices = 0;
  let maintainedMonths = 0;
  let withdrawnMonths = 0;

  for (const [invoice, split] of Object.entries(invoiceMonthSplits)) {
    const m = split.maintained || 0;
    const w = split.withdrawn || 0;

    maintainedMonths += m;
    withdrawnMonths += w;

    if (m > 0) maintainedInvoices += 1;
    if (w > 0) withdrawnInvoices += 1;
  }

  const showResubSummary = data.showResubSummary;

  res.render('version-48/uk-claims/resubmissions/resubmission-summary', {
    data,
    showResubSummary,
    maintainedInvoices,
    withdrawnInvoices,
    maintainedMonths,
    withdrawnMonths
  });
});


// Create new resubmission (import S102 XML)
router.post([/enter-date-s102-received/], function(req, res) {

  const data = req.session.data;

  // Date S102 received
  const day = req.body['date-s102-received-day'];
  const month = req.body['date-s102-received-month'];
  const year = req.body['date-s102-received-year'];

  // Save date in DD/MM/YYYY format
  if (day && month && year) {
    data['date-s102-received'] = `${day}/${month}/${year}`;
  } else {
    data['date-s102-received'] = '10/12/2026';
  }

  // Redirect to upload S102 XML
  res.redirect('/version-48/uk-claims/resubmissions/upload-s102');

});

// Upload the S102 XML file
router.post([/upload-s102/], function(req, res) {

  // Redirect to check the uploaded file is correct
  res.redirect('/version-48/uk-claims/resubmissions/check-s102-upload');
});

// Check the uploaded file is correct
router.post([/check-s102-upload/], function(req, res) {

  // Redirect to Uploading screen
  res.redirect('/version-48/uk-claims/resubmissions/pause-uploading-s102-invoices');
});

// Uploading contested invoices from the S102 XML file
router.post([/pause-uploading-s102-invoices/], function(req, res) {

  // Redirect to Uploading screen
  res.redirect('/version-48/uk-claims/resubmissions/confirm-s102-contested-invoices');
});

// Check the contested invoices match those in RINA
router.post([/confirm-s102-contested-invoices/], function(req, res) {

  // Redirect to Confirmation resubmission created screen
  res.redirect('/version-48/uk-claims/resubmissions/cya-s102-contested-invoices');
});

// Check the contested invoices match those in RINA
router.post([/cya-s102-contested-invoices/], function(req, res) {

  // Conditional flag to track resubmission
  req.session.data['create-new-resub'] = 'yes';
  req.session.data.resubStatus = 'invoices-added-to-resub';

  // Redirect to Confirmation resubmission created screen
  res.redirect('/version-48/uk-claims/resubmissions/confirmation-resubmission-created');
});

// Create new resubmission
router.post([/create-new-resubmission/], function(req, res) {
  // Date contestation received
  const receivedDay = req.body['date-contestation-received-day'];
  const receivedMonth = req.body['date-contestation-received-month'];
  const receivedYear = req.body['date-contestation-received-year'];
  const dateContestationReceived = receivedDay && receivedMonth && receivedYear
    ? `${receivedDay}/${receivedMonth}/${receivedYear}`
    : '12/03/2025';
  req.session.data['date-contestation-received'] = dateContestationReceived;

  // Date on contestation letter
  const letterDay = req.body['date-on-contestation-letter-day'];
  const letterMonth = req.body['date-on-contestation-letter-month'];
  const letterYear = req.body['date-on-contestation-letter-year'];
  const dateOnContestationLetter = letterDay && letterMonth && letterYear
    ? `${letterDay}/${letterMonth}/${letterYear}`
    : '12/03/2025';
  req.session.data['date-on-contestation-letter'] = dateOnContestationLetter;

  // Date acknowledgement letter sent to the member state
  const acknowledgmentLetterDay = req.body['date-acknowledgement-letter-sent-to-ms-day'];
  const acknowledgmentLetterMonth = req.body['date-acknowledgement-letter-sent-to-ms-month'];
  const acknowledgmentLetterYear = req.body['date-acknowledgement-letter-sent-to-ms-year'];
  const dateAcknowledgementLetterSent = acknowledgmentLetterDay && acknowledgmentLetterMonth && acknowledgmentLetterYear
    ? `${acknowledgmentLetterDay}/${acknowledgmentLetterMonth}/${acknowledgmentLetterYear}`
    : 'Not provided';
  req.session.data['date-acknowledgement-letter-sent-to-ms'] = dateAcknowledgementLetterSent;

  // Store other form fields
  req.session.data['number-of-contested-invoices'] = req.body['number-of-contested-invoices'];
  req.session.data['number-of-contested-months'] = req.body['number-of-contested-months'];
  req.session.data['member-state-reference'] = req.body['member-state-reference'];

  // Redirect to next screen
  res.redirect('/version-48/uk-claims/resubmissions/create-new-resubmission-cya');
});

// Pull through the input data onto the cya screen
router.get([/create-new-resubmission-cya/], function(req, res) {

  // Conditional flag to track resubmission
  req.session.data['create-new-resub'] = 'yes';

  res.render('version-48/uk-claims/resubmissions/create-new-resubmission-cya', {
    data: req.session.data
  });
});


// Edit resubmission details
router.post([/edit-resubmission-details/], function(req, res) {
  // New date contestation received
  const newReceivedDay = req.body['date-contestation-received-day'];
  const newReceivedMonth = req.body['date-contestation-received-month'];
  const newReceivedYear = req.body['date-contestation-received-year'];
  const newDateContestationReceived = newReceivedDay && newReceivedMonth && newReceivedYear
    ? `${newReceivedDay}/${newReceivedMonth}/${newReceivedYear}`
    : '31/08/2026';
  req.session.data['new-date-contestation-received'] = newDateContestationReceived;

  // New date on contestation letter
  const newLetterDay = req.body['new-date-on-contestation-letter-day'];
  const newLetterMonth = req.body['new-date-on-contestation-letter-month'];
  const newLetterYear = req.body['new-date-on-contestation-letter-year'];
  const newDateOnContestationLetter = newLetterDay && newLetterMonth && newLetterYear
    ? `${newLetterDay}/${newLetterMonth}/${newLetterYear}`
    : '31/08/2026';
  req.session.data['new-date-on-contestation-letter'] = newDateOnContestationLetter;

  // New date acknowledgement letter sent to the member state
  const newAcknowledgmentLetterDay = req.body['new-date-acknowledgement-letter-sent-to-ms-day'];
  const newAcknowledgmentLetterMonth = req.body['new-date-acknowledgement-letter-sent-to-ms-month'];
  const newAcknowledgmentLetterYear = req.body['new-date-acknowledgement-letter-sent-to-ms-year'];
  const newDateAcknowledgementLetterSent = newAcknowledgmentLetterDay && newAcknowledgmentLetterMonth && newAcknowledgmentLetterYear
    ? `${newAcknowledgmentLetterDay}/${newAcknowledgmentLetterMonth}/${newAcknowledgmentLetterYear}`
    : 'Not provided';
  req.session.data['new-date-acknowledgement-letter-sent-to-ms'] = newDateAcknowledgementLetterSent;

  // Store other form fields
  req.session.data['new-number-of-contested-invoices'] = req.body['new-number-of-contested-invoices'];
  req.session.data['new-number-of-contested-months'] = req.body['new-number-of-contested-months'];
  req.session.data['new-member-state-reference'] = req.body['new-member-state-reference'];

  // Redirect to next screen
  res.redirect('/version-48/uk-claims/resubmissions/edit-resubmission-details-cya');
});

// Pull through the input data onto the cya screen
router.get([/edit-resubmission-details-cya/], function(req, res) {

  // Conditional flag to track resubmission
  req.session.data['resub-shell-edited'] = 'yes';

  res.render('version-48/uk-claims/resubmissions/edit-resubmission-details-cya', {
    data: req.session.data
  });
});


// Handle invoice selection on the add-invoices-to-resubmission screen
router.post([/add-invoices-to-resubmission/], function(req, res) {
  const selectedInvoices = req.body.selectedInvoices || []; // array of invoice IDs

  // Save selected invoice IDs to session
  req.session.data.selectedInvoices = selectedInvoices;

  // Redirect to the confirmation/check screen
  res.redirect('/version-48/uk-claims/resubmissions/check-invoices-added-to-resubmission');
});


router.post([/check-invoices-added-to-resubmission/], function(req, res) {
  const selectedInvoices = req.body.selectedInvoices || []; // this is an array of selected IDs

  // Save them into the session
  req.session.data.selectedInvoices = selectedInvoices;

  // Optional: Set other status flags
  req.session.data['add-invoices-to-resub'] = 'yes';
  req.session.data.resubStatus = 'invoices-added-to-resub';
  req.session.data.showResubSummary = true;

  // Redirect to confirmation screen or back to resubmission overview
  res.redirect('/version-48/uk-claims/resubmissions/claim-resubmissions');
});



router.get([/claim-resubmissions/], function(req, res) {
  const data = req.session.data;

  if (req.query['create-new-resub']) {
    data['create-new-resub'] = req.query['create-new-resub'];
  }

  const existingStatus = data.resubStatus || '';

  const statusPriority = [
    'invoices-added-to-resub',
    'documents-to-be-generated',
    'ready-to-send',
    'resubmission-sent-to-dh',
    'resubmission-completed'
  ];

  const currentIndex = statusPriority.indexOf(existingStatus);
  let desiredStatus = existingStatus;

  // --- Date checks ---
  const dhDateEntered = data['date-resubmission-uploaded-to-dh-exchange'];
  const msDateEntered = data['date-resubmission-sent-to-ms'];

  if (dhDateEntered && msDateEntered) {
    if (statusPriority.indexOf('resubmission-completed') > currentIndex) {
      desiredStatus = 'resubmission-completed';
    }
  } else if (dhDateEntered) {
    if (statusPriority.indexOf('resubmission-sent-to-dh') > currentIndex) {
      desiredStatus = 'resubmission-sent-to-dh';
    }
  }

  // --- Invoice review checks ---
  const statuses = data.invoiceStatuses || {};
  const invoiceList = ['Jane', 'John'];

  const allReviewed = Object.keys(statuses).length === invoiceList.length &&
                      Object.values(statuses).every(status => status !== '');

  if (allReviewed) {
    if (statusPriority.indexOf('documents-to-be-generated') > statusPriority.indexOf(desiredStatus)) {
      desiredStatus = 'documents-to-be-generated';
    }
  }

  // --- Final save ---
  data.resubStatus = desiredStatus;

  res.render('version-48/uk-claims/resubmissions/claim-resubmissions', {
    data
  });
});

router.post([/resubmission-summary/], function (req, res) {
  const data = req.session.data;

  data['resub-summary-details-updated'] = 'yes';

  const existingStatus = data.resubStatus || '';

  // === Acknowledgement letter sent to MS date handling ===
  const acknowledgementLetterMSDay = req.body['date-acknowledgement-letter-sent-to-ms-day'];
  const acknowledgementLetterMSMonth = req.body['date-acknowledgement-letter-sent-to-ms-month'];
  const acknowledgementLetterMSYear = req.body['date-acknowledgement-letter-sent-to-ms-year'];

  const acknowledgementLetterMSDateEntered = acknowledgementLetterMSDay && acknowledgementLetterMSMonth && acknowledgementLetterMSYear;

  if (acknowledgementLetterMSDateEntered) {
    data['date-acknowledgement-letter-sent-to-ms'] = `${acknowledgementLetterMSDay}/${acknowledgementLetterMSMonth}/${acknowledgementLetterMSYear}`;
  } else if (!data['date-acknowledgement-letter-sent-to-ms']) {
    data['date-acknowledgement-letter-sent-to-ms'] = '';
  }

  // === Claim sent to MS date handling ===
  const msDay = req.body['date-resubmission-sent-to-ms-day'];
  const msMonth = req.body['date-resubmission-sent-to-ms-month'];
  const msYear = req.body['date-resubmission-sent-to-ms-year'];

  const msDateEntered = msDay && msMonth && msYear;

  if (msDateEntered) {
    data['date-resubmission-sent-to-ms'] = `${msDay}/${msMonth}/${msYear}`;
  } else if (!data['date-resubmission-sent-to-ms']) {
    data['date-resubmission-sent-to-ms'] = '';
  }

  // === DH Date Handling ===
  const dhDay = req.body['date-resubmission-uploaded-to-dh-exchange-day'];
  const dhMonth = req.body['date-resubmission-uploaded-to-dh-exchange-month'];
  const dhYear = req.body['date-resubmission-uploaded-to-dh-exchange-year'];

  const dhDateEntered = dhDay && dhMonth && dhYear;

  if (dhDateEntered) {
    data['date-resubmission-uploaded-to-dh-exchange'] = `${dhDay}/${dhMonth}/${dhYear}`;
  } else if (!data['date-resubmission-uploaded-to-dh-exchange']) {
    data['date-resubmission-uploaded-to-dh-exchange'] = '';
  }

  // === Status Upgrade Logic ===
  const statusPriority = [
    'invoices-added-to-resub',
    'documents-to-be-generated',
    'ready-to-send',
    'resubmission-sent-to-dh',
    'resubmission-completed'
  ];

  const reviewStatuses = [
    'documents-to-be-generated',
    'ready-to-send'
  ];

  let desiredStatus = existingStatus;

  if (reviewStatuses.includes(existingStatus)) {
    desiredStatus = existingStatus;
  } else {
    if (msDateEntered && dhDateEntered) {
      desiredStatus = 'resubmission-completed';
    } else if (dhDateEntered) {
      desiredStatus = 'resubmission-sent-to-dh';
    }
  }

  // Only promote if new status is later
  const currentIndex = statusPriority.indexOf(existingStatus);
  const desiredIndex = statusPriority.indexOf(desiredStatus);

  if (desiredIndex > currentIndex) {
    data.resubStatus = desiredStatus;
  } else {
    data.resubStatus = existingStatus;
  }

  // === Recheck invoice reviews and auto-upgrade ===
  const statuses = data.invoiceStatuses || {};
  const invoiceList = ['Jane', 'John'];

  const allReviewed = Object.keys(statuses).length === invoiceList.length &&
                      Object.values(statuses).every(status => status !== '');

  if (allReviewed) {
    const reviewIndex = statusPriority.indexOf('documents-to-be-generated');
    const currentStatusIndex = statusPriority.indexOf(data.resubStatus);

    if (reviewIndex > currentStatusIndex) {
      data.resubStatus = 'documents-to-be-generated';
    }
  }

  // === Claim delivered to MS date handling ===
  const deliveredToMSDay = req.body['date-resubmission-delivered-to-ms-day'];
  const deliveredToMSMonth = req.body['date-resubmission-sent-to-ms-month'];
  const deliveredToMSYear = req.body['date-resubmission-sent-to-ms-year'];

  if (deliveredToMSDay && deliveredToMSMonth && deliveredToMSYear) {
    data['date-resubmission-delivered-to-ms'] = `${deliveredToMSDay}/${deliveredToMSMonth}/${deliveredToMSYear}`;
  } else if (!data['date-resubmission-delivered-to-ms']) {
    data['date-resubmission-delivered-to-ms'] = '';
  }

  res.redirect('/version-48/uk-claims/resubmissions/resubmission-summary');
});



// Select reasons for contestation against each individual invoice //
router.post([/invoice-reasons-for-contestation/], function(req, res) {

  const invoice = req.body.invoice;
  const reasonsForContestation = req.body['reasons-for-contestation'];
  const otherContestationReason = req.body['other-contestation-reason'];


  // Store the date actual costs cover from
  const dateAverageCostsShouldCoverFromDay = req.body['date-actual-costs-should-cover-from-day'];
  const dateAverageCostsShouldCoverFromMonth = req.body['date-actual-costs-should-cover-from-month'];
  const dateAverageCostsShouldCoverFromYear = req.body['date-actual-costs-should-cover-from-year'];
  const dateAverageCostsShouldCoverFrom = dateAverageCostsShouldCoverFromDay && dateAverageCostsShouldCoverFromMonth && dateAverageCostsShouldCoverFromYear
    ? `${dateAverageCostsShouldCoverFromDay}/${dateAverageCostsShouldCoverFromMonth}/${dateAverageCostsShouldCoverFromYear}`
    : '01/01/2025';
  req.session.data['date-actual-costs-should-cover-from'] = dateAverageCostsShouldCoverFrom;


  // Store the date actual costs cover until
  const dateAverageCostsShouldCoverUntilDay = req.body['date-actual-costs-should-cover-until-day'];
  const dateAverageCostsShouldCoverUntilMonth = req.body['date-actual-costs-should-cover-until-month'];
  const dateAverageCostsShouldCoverUntilYear = req.body['date-actual-costs-should-cover-until-year'];
  const dateAverageCostsShouldCoverUntil = dateAverageCostsShouldCoverUntilDay && dateAverageCostsShouldCoverUntilMonth && dateAverageCostsShouldCoverUntilYear
    ? `${dateAverageCostsShouldCoverUntilDay}/${dateAverageCostsShouldCoverUntilMonth}/${dateAverageCostsShouldCoverUntilYear}`
    : '01/01/2025';
  req.session.data['date-actual-costs-should-cover-until'] = dateAverageCostsShouldCoverUntil;


  // Store the duplicated global IMO reference and the duplicated individual IMO number
  const duplicatedGlobalIMOReference = req.body['duplicated-global-imo-reference'];
  const duplicatedIndividualIMONumber = req.body['duplicated-individual-imo-number'];

  req.session.data['duplicated-global-imo-reference'] = duplicatedGlobalIMOReference;
  req.session.data['duplicated-individual-imo-number'] = duplicatedIndividualIMONumber;


  // Store the date the entitlement in the state of residence started on
  const dateEntitlementInStateOfResidenceStartedOnDay = req.body['date-entitlement-in-state-of-residence-started-on-day'];
  const dateEntitlementInStateOfResidenceStartedOnMonth = req.body['date-entitlement-in-state-of-residence-started-on-month'];
  const dateEntitlementInStateOfResidenceStartedOnYear = req.body['date-entitlement-in-state-of-residence-started-on-year'];
  const dateEntitlementInStateOfResidenceStartedOn = dateEntitlementInStateOfResidenceStartedOnDay && dateEntitlementInStateOfResidenceStartedOnMonth && dateEntitlementInStateOfResidenceStartedOnYear
    ? `${dateEntitlementInStateOfResidenceStartedOnDay}/${dateEntitlementInStateOfResidenceStartedOnMonth}/${dateEntitlementInStateOfResidenceStartedOnYear}`
    : '01/01/2025';
  req.session.data['date-entitlement-in-state-of-residence-started-on'] = dateEntitlementInStateOfResidenceStartedOn;


  // Store the date the family member became entitled to benefits in their state of residence
  const dateFamilyMemberBecameEntitledToBenefitsInStateOfResidenceDay = req.body['date-family-member-became-entitled-to-benefits-in-state-of-residence-day'];
  const dateFamilyMemberBecameEntitledToBenefitsInStateOfResidenceMonth = req.body['date-family-member-became-entitled-to-benefits-in-state-of-residence-month'];
  const dateFamilyMemberBecameEntitledToBenefitsInStateOfResidenceYear = req.body['date-family-member-became-entitled-to-benefits-in-state-of-residence-year'];
  const dateFamilyMemberBecameEntitledToBenefitsInStateOfResidence = dateFamilyMemberBecameEntitledToBenefitsInStateOfResidenceDay && dateFamilyMemberBecameEntitledToBenefitsInStateOfResidenceMonth && dateFamilyMemberBecameEntitledToBenefitsInStateOfResidenceYear
    ? `${dateFamilyMemberBecameEntitledToBenefitsInStateOfResidenceDay}/${dateFamilyMemberBecameEntitledToBenefitsInStateOfResidenceMonth}/${dateFamilyMemberBecameEntitledToBenefitsInStateOfResidenceYear}`
    : '01/01/2025';
  req.session.data['date-family-member-became-entitled-to-benefits-in-state-of-residence'] = dateFamilyMemberBecameEntitledToBenefitsInStateOfResidence;


  // Store the date the person began receiving a state pension from their state of residence
  const datePersonBeganReceivingPensionInStateOfResidenceDay = req.body['date-person-began-receiving-pension-in-state-of-residence-day'];
  const datePersonBeganReceivingPensionInStateOfResidenceMonth = req.body['date-person-began-receiving-pension-in-state-of-residence-month'];
  const datePersonBeganReceivingPensionInStateOfResidenceYear = req.body['date-person-began-receiving-pension-in-state-of-residence-year'];
  const datePersonBeganReceivingPensionInStateOfResidence = datePersonBeganReceivingPensionInStateOfResidenceDay && datePersonBeganReceivingPensionInStateOfResidenceMonth && datePersonBeganReceivingPensionInStateOfResidenceYear
    ? `${datePersonBeganReceivingPensionInStateOfResidenceDay}/${datePersonBeganReceivingPensionInStateOfResidenceMonth}/${datePersonBeganReceivingPensionInStateOfResidenceYear}`
    : '01/01/2025';
  req.session.data['date-person-began-receiving-pension-in-state-of-residence'] = datePersonBeganReceivingPensionInStateOfResidence;


  // Store the date the person died
  const datePersonDiedDay = req.body['date-person-died-day'];
  const datePersonDiedMonth = req.body['date-person-died-month'];
  const datePersonDiedYear = req.body['date-person-died-year'];
  const datePersonDied = datePersonDiedDay && datePersonDiedMonth && datePersonDiedYear
    ? `${datePersonDiedDay}/${datePersonDiedMonth}/${datePersonDiedYear}`
    : '01/01/2025';
  req.session.data['date-person-died'] = datePersonDied;


  // Store the IMO was introduced after the deadline
  const dateIMOIntroducedAfterDeadlineDay = req.body['date-imo-introduced-after-deadline-day'];
  const dateIMOIntroducedAfterDeadlineMonth = req.body['date-imo-introduced-after-deadline-month'];
  const dateIMOIntroducedAfterDeadlineYear = req.body['date-imo-introduced-after-deadline-year'];
  const dateIMOIntroducedAfterDeadline = dateIMOIntroducedAfterDeadlineDay && dateIMOIntroducedAfterDeadlineMonth && dateIMOIntroducedAfterDeadlineYear
    ? `${dateIMOIntroducedAfterDeadlineDay}/${dateIMOIntroducedAfterDeadlineMonth}/${dateIMOIntroducedAfterDeadlineYear}`
    : '01/01/2025';
  req.session.data['date-imo-introduced-after-deadline'] = dateIMOIntroducedAfterDeadline;


  // Store the date the contestation IMO reply was received after the deadline
  const dateContestationIMOReplyReceivedAfterDeadlineDay = req.body['date-contestation-imo-reply-received-after-deadline-day'];
  const dateContestationIMOReplyReceivedAfterDeadlineMonth = req.body['date-contestation-imo-reply-received-after-deadline-month'];
  const dateContestationIMOReplyReceivedAfterDeadlineYear = req.body['date-contestation-imo-reply-received-after-deadline-year'];
  const dateContestationIMOReplyReceivedAfterDeadline = dateContestationIMOReplyReceivedAfterDeadlineDay && dateContestationIMOReplyReceivedAfterDeadlineMonth && dateContestationIMOReplyReceivedAfterDeadlineYear
    ? `${dateContestationIMOReplyReceivedAfterDeadlineDay}/${dateContestationIMOReplyReceivedAfterDeadlineMonth}/${dateContestationIMOReplyReceivedAfterDeadlineYear}`
    : '01/01/2025';
  req.session.data['date-contestation-imo-reply-received-after-deadline'] = dateContestationIMOReplyReceivedAfterDeadline;


  // Store the date the person moved to another state
  const datePersonMovedToAnotherStateDay = req.body['date-person-moved-to-another-state-day'];
  const datePersonMovedToAnotherStateMonth = req.body['date-person-moved-to-another-state-month'];
  const datePersonMovedToAnotherStateYear = req.body['date-person-moved-to-another-state-year'];
  const datePersonMovedToAnotherState = datePersonMovedToAnotherStateDay && datePersonMovedToAnotherStateMonth && datePersonMovedToAnotherStateYear
    ? `${datePersonMovedToAnotherStateDay}/${datePersonMovedToAnotherStateMonth}/${datePersonMovedToAnotherStateYear}`
    : '01/01/2025';
  req.session.data['date-person-moved-to-another-state'] = datePersonMovedToAnotherState;


  // Store reasons and other reason text linked to invoice
  if (!req.session.data.contestation_reasons) {
    req.session.data.contestation_reasons = {};
  }

  req.session.data.contestation_reasons[invoice] = {
    reasons: Array.isArray(reasonsForContestation) ? reasonsForContestation : [reasonsForContestation], 
    otherContestationReason: otherContestationReason
  };

  res.redirect('/version-48/uk-claims/resubmissions/invoice-reasons-for-contestation?invoice=' + invoice);
});

// Pull through the selected reasons and reload the screen
router.get([/invoice-reasons-for-contestation/], function(req, res) {
  res.render('version-48/uk-claims/resubmissions/invoice-reasons-for-contestation', {
    data: req.session.data
  });
});


// Partially maintain and partially withdraw journey //
// Enter the new accounting period
router.post([/enter-revised-accounting-period/], function(req, res) {

  // Start date of first maintained month date
  const startDateAccountingPeriodDay = req.body['start-date-accounting-period-day'];
  const startDateAccountingPeriodMonth = req.body['start-date-accounting-period-month'];
  const startDateAccountingPeriodYear = req.body['start-date-accounting-period-year'];
  const startDateAccountingPeriod = startDateAccountingPeriodDay && startDateAccountingPeriodMonth && startDateAccountingPeriodYear
    ? `${startDateAccountingPeriodDay}/${startDateAccountingPeriodMonth}/${startDateAccountingPeriodYear}`
    : '01/09/2025';
  req.session.data['start-date-accounting-period'] = startDateAccountingPeriod;

  // End date of last maintained month date
  const endDateAccountingPeriodDay = req.body['end-date-accounting-period-day'];
  const endDateAccountingPeriodMonth = req.body['end-date-accounting-period-month'];
  const endDateAccountingPeriodYear = req.body['end-date-accounting-period-year'];
  const endDateAccountingPeriod = endDateAccountingPeriodDay && endDateAccountingPeriodMonth && endDateAccountingPeriodYear
    ? `${endDateAccountingPeriodDay}/${endDateAccountingPeriodMonth}/${endDateAccountingPeriodYear}`
    : '30/09/2025';
  req.session.data['end-date-accounting-period'] = endDateAccountingPeriod;

  // Redirect to the confirm partial
  res.redirect('/version-48/uk-claims/resubmissions/reasons-to-partially-maintain-and-withdraw-months');
});

// Select the reasons to partially maintain the months
router.post([/reasons-to-partially-maintain-and-withdraw-months/], function(req, res) {

  // Store the reasons for partially maintaining months
  const reasonToPartiallyMaintainAndWithdrawMonths = req.body['reasons-to-partially-maintain-and-withdraw-months'];
  req.session.data['reasons-to-partially-maintain-and-withdraw-months'] = reasonToPartiallyMaintainAndWithdrawMonths;

  // Store the date the primary entitlement in state of residence started on
  const datePrimaryEntitlementStartedInStateOfResidenceDayPartial= req.body['date-primary-entitlement-in-state-of-residence-starts-on-partial'];
  const datePrimaryEntitlementStartedInStateOfResidenceMonthPartial = req.body['date-primary-entitlement-in-state-of-residence-starts-on-partial'];
  const datePrimaryEntitlementStartedInStateOfResidenceYearPartial = req.body['date-primary-entitlement-in-state-of-residence-starts-on-partial'];
  
  // Combine to form the full date (or use a default if not provided)
  const datePrimaryEntitlementStartedInStateOfResidencePartial = datePrimaryEntitlementStartedInStateOfResidenceDayPartial && datePrimaryEntitlementStartedInStateOfResidenceMonthPartial && datePrimaryEntitlementStartedInStateOfResidenceYearPartial
  ? `${datePrimaryEntitlementStartedInStateOfResidenceDayPartial}/${datePrimaryEntitlementStartedInStateOfResidenceMonthPartial}/${datePrimaryEntitlementStartedInStateOfResidenceYearPartial}` 
  : '17/04/2024';
  req.session.data['date-primary-entitlement-in-state-of-residence-starts-on-partial'] = datePrimaryEntitlementStartedInStateOfResidencePartial;

  // Store the date the state pension was received
  const dateStatePensionReceivedDayPartial = req.body['date-state-pension-received-day-partial'];
  const dateStatePensionReceivedMonthPartial = req.body['date-state-pension-received-month-partial'];
  const dateStatePensionReceivedYearPartial = req.body['date-state-pension-received-year-partial'];
  
  // Combine to form the full date (or use a default if not provided)
  const dateStatePensionReceivedPartial = dateStatePensionReceivedDayPartial && dateStatePensionReceivedMonthPartial && dateStatePensionReceivedYearPartial
  ? `${dateStatePensionReceivedDayPartial}/${dateStatePensionReceivedMonthPartial}/${dateStatePensionReceivedYearPartial}` 
  : '17/04/2024';
  req.session.data['date-state-pension-received-partial'] = dateStatePensionReceivedPartial;


  // Check if reason includes 'Information requested updated [04]' and redirect conditionally
  if (reasonToPartiallyMaintainAndWithdrawMonths === 'Information requested updated [04]') {
    return res.redirect('/version-48/uk-claims/resubmissions/select-information-requested-partially-maintain-and-withdraw');
  }

  // Redirect to select the source of the partial withdrawal request
  res.redirect('/version-48/uk-claims/resubmissions/source-of-partial-withdrawal');
});

// Select the type of information requested if applicable
router.post([/select-information-requested-partially-maintain-and-withdraw/], function(req, res) {

  // Store the reasons for maintaining months
  const typeInformationRequestedPartiallyMaintainAndWithdraw = req.body['type-information-requested-partially-maintain-and-withdraw'];
  req.session.data['type-information-requested-partially-maintain-and-withdraw'] = typeInformationRequestedPartiallyMaintainAndWithdraw;

  // Redirect to check your answers (maintain)
  res.redirect('/version-48/uk-claims/resubmissions/source-of-partial-withdrawal');
});

// Who made the request to partially withdraw?
router.post([/source-of-partial-withdrawal/], function(req, res) {

  // Store the source of the partial withdrawal request
  const sourceOfPartialWithdrawal = req.body['partial-withdrawal-source'];
  req.session.data['partial-withdrawal-source'] = sourceOfPartialWithdrawal;

  // Redirect to add additional comments (optional)
  res.redirect('/version-48/uk-claims/resubmissions/partial-additional-comments');
});

// Add additional comments (optional)
router.post([/partial-additional-comments/], function(req, res) {

  // Retrieve and trim additional comments (default to empty string if not provided)
  const partialComments = (req.body['partial-additional-comments'] || '').trim();

  // Store comments in session data
  req.session.data['partial-additional-comments'] = partialComments;

  // Set flag based on whether a comment was entered
  req.session.data['add-partial-additional-comments'] = partialComments ? 'yes' : 'no';

  // Redirect to the resubmission page
  res.redirect('/version-48/uk-claims/resubmissions/cya-partial-maintain-and-partial-withdraw');
});

// Pull through the input data onto the cya screen
router.get([/cya-partial-maintain-and-partial-withdraw/], function(req, res) {
  res.render('version-48/uk-claims/resubmissions/cya-partial-maintain-and-partial-withdraw', {
    data: req.session.data
  });
});

// Redirect CYA to Invoices within the resubmission screen
router.post([/cya-partial-maintain-and-partial-withdraw/], function(req, res) {

  const invoice = req.session.data.invoice; // e.g. 'John'
  const invoiceMonths = {
    'Jane': 0,
    'John': 4
  };

  // Set status as 'Partial'
  req.session.data.invoiceStatuses = req.session.data.invoiceStatuses || {};
  if (invoice) {
    req.session.data.invoiceStatuses[invoice] = 'Partial';
  }

  // Set or update the split of maintained/withdrawn months for this invoice
  req.session.data.invoiceMonthSplits = req.session.data.invoiceMonthSplits || {};

  req.session.data.invoiceMonthSplits[invoice] = {
    maintained: 1, // 1 month maintained from John
    withdrawn: 6   // 3 months withdrawn from Jane plus 3 months withdrawn from John
  };

  res.redirect('/version-48/uk-claims/resubmissions/invoices-within-resubmission');
});



// Withdraw journey //
// Who made the request to withdraw?
router.post([/source-of-withdrawal/], function(req, res) {

  // Store the source of the withdrawal request
  const sourceOfWithdrawal = req.body['withdrawal-source'];
  req.session.data['withdrawal-source'] = sourceOfWithdrawal;

  // Redirect to select the reasons for withdrawing months claimed
  res.redirect('/version-48/uk-claims/resubmissions/reasons-to-withdraw-months');
});

// Select the reasons to withdraw the months
router.post([/reasons-to-withdraw-months/], function(req, res) {

  // Store the reasons for  withdrawing months
  const reasonToWithdrawMonths = req.body['reasons-to-withdraw-months'];
  req.session.data['reasons-to-withdraw-months'] = reasonToWithdrawMonths;

  // Store the date the contestation was received (after deadline)
  const datePrimaryEntitlementInStateOfResidenceStartsOnDayWithdraw = req.body['date-primary-entitlement-in-state-of-residence-starts-on-day-withdraw'];
  const datePrimaryEntitlementInStateOfResidenceStartsOnMonthWithdraw = req.body['date-primary-entitlement-in-state-of-residence-starts-on-month-withdraw'];
  const datePrimaryEntitlementInStateOfResidenceStartsOnYearWithdraw = req.body['date-primary-entitlement-in-state-of-residence-starts-on-year-withdraw'];
  
  // Combine to form the full date (or use a default if not provided)
  const datePrimaryEntitlementInStateOfResidenceStartsOnWithdraw = datePrimaryEntitlementInStateOfResidenceStartsOnDayWithdraw && datePrimaryEntitlementInStateOfResidenceStartsOnMonthWithdraw && datePrimaryEntitlementInStateOfResidenceStartsOnYearWithdraw
  ? `${datePrimaryEntitlementInStateOfResidenceStartsOnDayWithdraw}/${datePrimaryEntitlementInStateOfResidenceStartsOnMonthWithdraw}/${datePrimaryEntitlementInStateOfResidenceStartsOnYearWithdraw}` 
  : '17/04/2026';
  req.session.data['date-primary-entitlement-in-state-of-residence-starts-on-withdraw'] = datePrimaryEntitlementInStateOfResidenceStartsOnWithdraw;


  // Store the date the state pension was received
  const dateStatePensionReceivedDayWithdraw = req.body['date-state-pension-received-day-withdraw'];
  const dateStatePensionReceivedMonthWithdraw = req.body['date-state-pension-received-month-withdraw'];
  const dateStatePensionReceivedYearWithdraw = req.body['date-state-pension-received-year-withdraw'];
  
  // Combine to form the full date (or use a default if not provided)
  const dateStatePensionReceivedWithdraw = dateStatePensionReceivedDayWithdraw && dateStatePensionReceivedMonthWithdraw && dateStatePensionReceivedYearWithdraw
  ? `${dateStatePensionReceivedDayWithdraw}/${dateStatePensionReceivedMonthWithdraw}/${dateStatePensionReceivedYearWithdraw}` 
  : '17/04/2024';
  req.session.data['date-state-pension-received-withdraw'] = dateStatePensionReceivedWithdraw;

  // Redirect to add additional comments (optional)
  res.redirect('/version-48/uk-claims/resubmissions/withdraw-additional-comments');
});

// Add additional comments (optional)
router.post([/withdraw-additional-comments/], function(req, res) {

  // Retrieve and trim additional comments (default to empty string if not provided)
  const withdrawComments = (req.body['withdraw-additional-comments'] || '').trim();

  // Store comments in session data
  req.session.data['withdraw-additional-comments'] = withdrawComments;

  // Set flag based on whether a comment was entered
  req.session.data['add-withdraw-additional-comments'] = withdrawComments ? 'yes' : 'no';

  // Redirect to the resubmission page
  res.redirect('/version-48/uk-claims/resubmissions/cya-withdraw');
});

router.post([/cya-withdraw/], function(req, res) {
  const invoice = req.session.data.invoice; // e.g. 'Jane'
  const invoiceMonths = {
    'Jane': 0,
    'John': 4
  };

  // Set invoice status
  req.session.data.invoiceStatuses = req.session.data.invoiceStatuses || {};
  if (invoice) {
    req.session.data.invoiceStatuses[invoice] = 'Withdrawn';
  }

  // Set or update invoiceMonthSplits
  req.session.data.invoiceMonthSplits = req.session.data.invoiceMonthSplits || {};

  req.session.data.invoiceMonthSplits[invoice] = {
    maintained: 0,
    withdrawn: invoiceMonths[invoice] || 0
  };

  res.redirect('/version-48/uk-claims/resubmissions/invoices-within-resubmission');
});



// Maintain journey //
// Select the reasons to  maintain the months
router.post([/reasons-to-maintain-months/], function(req, res) {

  // Store the reasons for maintaining months
  const reasonToMaintainMonths = req.body['reasons-to-maintain-months'];
  req.session.data['reasons-to-maintain-months'] = reasonToMaintainMonths;

  // Store the date the contestation was received (after deadline)
  const dateContestationReceivedAfterDeadlineDayMaintain = req.body['date-contestation-received-after-deadline-day-maintain'];
  const dateContestationReceivedAfterDeadlineMonthMaintain = req.body['date-contestation-received-after-deadline-month-maintain'];
  const dateContestationReceivedAfterDeadlineYearMaintain = req.body['date-contestation-received-after-deadline-year-maintain'];
  
  // Combine to form the full date (or use a default if not provided)
  const dateContestationReceivedAfterDeadlineMaintain = dateContestationReceivedAfterDeadlineDayMaintain && dateContestationReceivedAfterDeadlineMonthMaintain && dateContestationReceivedAfterDeadlineYearMaintain 
  ? `${dateContestationReceivedAfterDeadlineDayMaintain}/${dateContestationReceivedAfterDeadlineMonthMaintain}/${dateContestationReceivedAfterDeadlineYearMaintain}` 
  : '17/04/2026';
  req.session.data['date-contestation-received-after-deadline-maintain'] = dateContestationReceivedAfterDeadlineMaintain;


  // Store the date the state pension was received
  const dateStatePensionReceivedDayMaintain = req.body['date-state-pension-received-day-maintain'];
  const dateStatePensionReceivedMonthMaintain = req.body['date-state-pension-received-month-maintain'];
  const dateStatePensionReceivedYearMaintain = req.body['date-state-pension-received-year-maintain'];
  
  // Combine to form the full date (or use a default if not provided)
  const dateStatePensionReceivedMaintain = dateStatePensionReceivedDayMaintain && dateStatePensionReceivedMonthMaintain && dateStatePensionReceivedYearMaintain 
  ? `${dateStatePensionReceivedDayMaintain}/${dateStatePensionReceivedMonthMaintain}/${dateStatePensionReceivedYearMaintain}` 
  : '17/04/2024';
  req.session.data['date-state-pension-received-maintain'] = dateStatePensionReceivedMaintain;

  // Check if reason includes 'Information requested updated [04]' and redirect conditionally
  if (reasonToMaintainMonths === 'Information requested updated [04]') {
    return res.redirect('/version-48/uk-claims/resubmissions/select-information-requested-maintain');
  }

  // Redirect to check your answers (maintain)
  res.redirect('/version-48/uk-claims/resubmissions/maintain-additional-comments');
});

// Select the type of information requested if applicable
router.post([/select-information-requested-maintain/], function(req, res) {

  // Store the reasons for maintaining months
  const typeInformationRequestedMaintain = req.body['type-information-requested-maintain'];
  req.session.data['type-information-requested-maintain'] = typeInformationRequestedMaintain;

  // Redirect to check your answers (maintain)
  res.redirect('/version-48/uk-claims/resubmissions/maintain-additional-comments');
});

// Add additional comments (optional)
router.post([/maintain-additional-comments/], function(req, res) {

  // Retrieve and trim additional comments (default to empty string if not provided)
  const maintainComments = (req.body['maintain-additional-comments'] || '').trim();

  // Store comments in session data
  req.session.data['maintain-additional-comments'] = maintainComments;

  // Set flag based on whether a comment was entered
  req.session.data['add-maintain-additional-comments'] = maintainComments ? 'yes' : 'no';

  // Redirect to the resubmission page
  res.redirect('/version-48/uk-claims/resubmissions/cya-maintain');
});

// Pull through the input data onto the cya screen
router.get([/cya-maintain/], function(req, res) {
  res.render('version-48/uk-claims/resubmissions/cya-maintain', {
    data: req.session.data
  });
});

// Redirect cya to Invoices within the resubmission screen
router.post([/cya-maintain/], function(req, res) {
  const invoice = req.session.data.invoice;

  // Original months per invoice
  const invoiceMonths = {
    'Jane': 0,
    'John': 4
  };

  if (invoice) {
    req.session.data.invoiceStatuses = req.session.data.invoiceStatuses || {};
    req.session.data.invoiceStatuses[invoice] = 'Maintained';

    // Update invoiceMonthSplits
    req.session.data.invoiceMonthSplits = req.session.data.invoiceMonthSplits || {};
    req.session.data.invoiceMonthSplits[invoice] = {
      maintained: invoiceMonths[invoice] || 0,
      withdrawn: 0
    };
  }

  res.redirect('/version-48/uk-claims/resubmissions/invoices-within-resubmission');
});


router.get([/invoices-within-resubmission/], function (req, res) {
  const data = req.session.data;
  const statuses = data.invoiceStatuses || {};
  const invoiceList = ['Jane', 'John'];

  const allReviewed = Object.keys(statuses).length === invoiceList.length &&
                      Object.values(statuses).every(status => status !== '');

  const currentStatus = data.resubStatus;

  // Update to 'documents-to-be-generated' if everything reviewed and we're still in early status
  if (allReviewed && (!currentStatus || currentStatus === 'invoices-added-to-resub')) {
    data.resubStatus = 'documents-to-be-generated';
  }

  // Handle transitions
  if (req.query['documents-to-be-generated'] === 'yes') {
    data.resubStatus = 'ready-to-send';
  }

  res.render('version-48/uk-claims/resubmissions/invoices-within-resubmission', {
    data
  });
});

router.get([/invoice-details/], function(req, res) {
  res.render('version-48/uk-claims/resubmissions/invoice-details', {
    data: req.session.data
  });
});



// Choose a file to upload
router.post([/invoice-upload-evidence/], function(req, res) {

  const uploadAdditionalEvidence = req.session.data['upload-additional-evidence']

  if (uploadAdditionalEvidence === 'yes'){
    res.redirect('/version-48/uk-claims/resubmissions/invoice-upload-additional-evidence?more-evidence=yes')
  } else {
    res.redirect('/version-48/uk-claims/resubmissions/invoice-upload-additional-evidence')
  }

})

// Do you want to upload additional evidence?
router.post([/invoice-upload-additional-evidence/], function(req, res) {
  
  const uploadAdditionalEvidence = req.session.data['upload-additional-evidence']

  if (uploadAdditionalEvidence === 'yes'){
    res.redirect('/version-48/uk-claims/resubmissions/invoice-upload-evidence?upload-additional-evidence=yes')
  } else {
    res.redirect('/version-48/uk-claims/resubmissions/check-uploaded-invoice-evidence')
  }

})

// Check the chosen evidence to upload
router.post([/check-uploaded-invoice-evidence/], function(req, res) {

  // Conditional flag to track if evidence has been uploaded
  req.session.data['upload-new-evidence'] = 'yes';

  // Redirect to the resubmission page
  res.redirect('/version-48/uk-claims/resubmissions/invoice-evidence');
});



// Pull through and populate Resubmission history throughout different stages of resub journey
router.get([/resubmission-history/], function (req, res) {
  const data = req.session.data;

  const summaryUpdated = data['resub-summary-details-updated'] === 'yes';

  const showSentToMSRow = summaryUpdated && data['date-resubmission-sent-to-ms'];
  const showUploadedToDHRow = summaryUpdated && data['date-resubmission-uploaded-to-dh-exchange'];
  const showDeliveredToMSRow = summaryUpdated && data['date-resubmission-delivered-to-ms'];

  const isReadyToSend = data.resubStatus === 'ready-to-send';

  res.render('version-48/uk-claims/resubmissions/resubmission-history', {
    data,
    showSentToMSRow,
    showUploadedToDHRow,
    showDeliveredToMSRow,
    isReadyToSend
  });
});




 // Claim for reimbursement of fixed amounts (S110 - S113)

 const s110AgeBrackets = [
  '0 to 19 years',
  '20 to 64 years',
  '65 years and over'
];

// Map annual published costs and calculated average monthly costs
// by age bracket and article type
const s110AverageCosts = {
  '0 to 19 years': {
    article632a: {
      annualCost: '019-annual-cost-632a'
    },
    article632b: {
      annualCost: '019-annual-cost-632b',
      cost20: 'monthly-cost-019-632b-20',
      cost15: 'monthly-cost-019-632b-15'
    }
  },

  '20 to 64 years': {
    article632a: {
      annualCost: '2064-annual-cost-632a'
    },
    article632b: {
      annualCost: '2064-annual-cost-632b',
      cost20: 'monthly-cost-2064-632b-20',
      cost15: 'monthly-cost-2064-632b-15'
    }
  },

  '65 years and over': {
    article632a: {
      annualCost: '65-annual-cost-632a'
    },
    article632b: {
      annualCost: '65-annual-cost-632b',
      cost20: 'monthly-cost-65-632b-20',
      cost15: 'monthly-cost-65-632b-15'
    }
  }
};



// Select an age bracket
router.get([/select-age-bracket-for-conversion/], function (req, res) {

    const convertedAgeBrackets = req.session.data['converted-age-brackets'] || [];

    const remainingAgeBrackets = s110AgeBrackets.filter(bracket => !convertedAgeBrackets.includes(bracket)
    );

    // No brackets remain
    if (remainingAgeBrackets.length === 0) {
      return res.redirect(
        '/version-48/uk-claims/resubmissions/confirmation-claim-for-reimbursement-converted'
      );
    }

    // If only one bracket remains, skip selection
    if (remainingAgeBrackets.length === 1) {
      req.session.data['s110-age-bracket'] =
        remainingAgeBrackets[0];

      return res.redirect('/version-48/uk-claims/resubmissions/review-average-cost');
    }

    res.render('version-48/uk-claims/resubmissions/select-age-bracket-for-conversion',
      {
        remainingAgeBrackets,
        s110AgeBracket: req.session.data['s110-age-bracket']
      }
    );
  }
);


// Save the selected age bracket
router.post([/select-age-bracket-for-conversion/], function (req, res) {

    const selectedAgeBracket = req.body['s110-age-bracket'];

    const convertedAgeBrackets = req.session.data['converted-age-brackets'] || [];

    const remainingAgeBrackets = s110AgeBrackets.filter(bracket => !convertedAgeBrackets.includes(bracket));

    // Only allow a bracket that has not already been converted
    if (!remainingAgeBrackets.includes(selectedAgeBracket)) {
      return res.redirect(
        '/version-48/uk-claims/resubmissions/select-age-bracket-for-conversion'
      );
    }

    req.session.data['s110-age-bracket'] = selectedAgeBracket;

    res.redirect('/version-48/uk-claims/resubmissions/review-average-cost');
  }
);


// Review the system-calculated average cost
router.get([/review-average-cost/], function (req, res) {

    const currentAgeBracket = req.session.data['s110-age-bracket'];

    // Ensure an age bracket has been selected
    if (!s110AverageCosts[currentAgeBracket]) {
      return res.redirect(
        '/version-48/uk-claims/resubmissions/select-age-bracket-for-conversion'
      );
    }

    const costKeys = s110AverageCosts[currentAgeBracket];

    res.render('version-48/uk-claims/resubmissions/review-average-cost',
      {
        s110AgeBracket: currentAgeBracket,
        averageCost20:
          req.session.data[costKeys.cost20],
        averageCost15:
          req.session.data[costKeys.cost15]
      }
    );
  }
);


// Confirm the age bracket conversion
router.post([/review-average-cost/], function (req, res) {

    const currentAgeBracket = req.session.data['s110-age-bracket'];

    const convertedAgeBrackets = req.session.data['converted-age-brackets'] || [];

    // Prevent duplicate or invalid conversions
    if (
      !s110AverageCosts[currentAgeBracket] ||
      convertedAgeBrackets.includes(currentAgeBracket)
    ) {
      return res.redirect('/version-48/uk-claims/resubmissions/select-age-bracket-for-conversion');
    }

    // Mark this age bracket as converted
    convertedAgeBrackets.push(currentAgeBracket);

    req.session.data['converted-age-brackets'] =convertedAgeBrackets;

    res.redirect('/version-48/uk-claims/resubmissions/confirmation-claim-for-reimbursement-converted');
  }
);


// Show conversion confirmation and remaining brackets
router.get([/confirmation-claim-for-reimbursement-converted/], function (req, res) {

    const convertedAgeBrackets = req.session.data['converted-age-brackets'] || [];

    const remainingAgeBrackets = s110AgeBrackets.filter(bracket => !convertedAgeBrackets.includes(bracket)
    );

    res.render('version-48/uk-claims/resubmissions/confirmation-claim-for-reimbursement-converted',
      {
        remainingAgeBrackets,
        s110AgeBracket: req.session.data['s110-age-bracket'],
        allAgeBracketsConverted:
          remainingAgeBrackets.length === 0
      }
    );
  }
);


// Continue after conversion confirmation
router.post([/confirmation-claim-for-reimbursement-converted/], function (req, res) {

    const convertedAgeBrackets = req.session.data['converted-age-brackets'] || [];

    const remainingAgeBrackets = s110AgeBrackets.filter(bracket => !convertedAgeBrackets.includes(bracket)
    );

    // All three age brackets have been converted
    if (remainingAgeBrackets.length === 0) {return res.redirect('/version-48/uk-claims/resubmissions/view-s110-conversion');
    }

    // Return to selection; the GET route skips it
    // automatically when only one bracket remains
    res.redirect('/version-48/uk-claims/resubmissions/select-age-bracket-for-conversion');
  }
);


// ============================================================
// S110 GLOBAL NOTE - 0 TO 19 YEARS
// ============================================================

router.get([/a019-s110-global-note/], function(req, res) {

  const data =
    req.session.data['a019-s110-global-note'] || {};

  const dateCostPublished = {
    day: req.session.data['date-cost-published-day'],
    month: req.session.data['date-cost-published-month'],
    year: req.session.data['date-cost-published-year']
  };

  res.render(
    'version-48/uk-claims/resubmissions/a019-s110-global-note',
    {
      data,
      dateCostPublished
    }
  );

});

router.post([/a019-s110-global-note/], function (req, res) {

  req.session.data['a019-s110-global-note'] = {
    dateConversionLetterSentToMSDay:
      req.body['date-conversion-letter-sent-to-ms-day'],

    dateConversionLetterSentToMSMonth:
      req.body['date-conversion-letter-sent-to-ms-month'],

    dateConversionLetterSentToMSYear:
      req.body['date-conversion-letter-sent-to-ms-year'],

    conversionLetterSentToMSBy:
      req.body['conversion-letter-sent-to-ms-by'],

    dateConversionLetterSentToDHSC_Day:
      req.body['date-conversion-letter-sent-to-dhsc-day'],

    dateConversionLetterSentToDHSC_Month:
      req.body['date-conversion-letter-sent-to-dhsc-month'],

    dateConversionLetterSentToDHSC_Year:
      req.body['date-conversion-letter-sent-to-dhsc-year'],

    conversionLetterSentToDHSCBy:
      req.body['conversion-letter-sent-to-dhsc-by'],

    dateS111AcknowledgementLetterReceivedDay:
      req.body['date-s111-acknowledgement-letter-received-day'],

    dateS111AcknowledgementLetterReceivedMonth:
      req.body['date-s111-acknowledgement-letter-received-month'],

    dateS111AcknowledgementLetterReceivedYear:
      req.body['date-s111-acknowledgement-letter-received-year']
  };

  res.redirect('/version-48/uk-claims/resubmissions/a019-s110-global-note');

});

router.get([/a019-claim-for-reimbursement-history/], function (req, res) {

  const data = req.session.data['a019-s110-global-note'] || {};

  res.render(
    'version-48/uk-claims/resubmissions/a019-claim-for-reimbursement-history',
    {
      data
    }
  );

});


// ============================================================
// S110 GLOBAL NOTE - 20 TO 64 YEARS
// ============================================================

router.get([/a2064-s110-global-note/], function(req, res) {

  const data =
    req.session.data['a2064-s110-global-note'] || {};

  const dateCostPublished = {
    day: req.session.data['date-cost-published-day'],
    month: req.session.data['date-cost-published-month'],
    year: req.session.data['date-cost-published-year']
  };

  res.render(
    'version-48/uk-claims/resubmissions/a2064-s110-global-note',
    {
      data,
      dateCostPublished
    }
  );

});

router.post([/a2064-s110-global-note/], function (req, res) {

  req.session.data['a2064-s110-global-note'] = {
    dateConversionLetterSentToMSDay:
      req.body['date-conversion-letter-sent-to-ms-day'],

    dateConversionLetterSentToMSMonth:
      req.body['date-conversion-letter-sent-to-ms-month'],

    dateConversionLetterSentToMSYear:
      req.body['date-conversion-letter-sent-to-ms-year'],

    conversionLetterSentToMSBy:
      req.body['conversion-letter-sent-to-ms-by'],

    dateConversionLetterSentToDHSC_Day:
      req.body['date-conversion-letter-sent-to-dhsc-day'],

    dateConversionLetterSentToDHSC_Month:
      req.body['date-conversion-letter-sent-to-dhsc-month'],

    dateConversionLetterSentToDHSC_Year:
      req.body['date-conversion-letter-sent-to-dhsc-year'],

    conversionLetterSentToDHSCBy:
      req.body['conversion-letter-sent-to-dhsc-by'],

    dateS111AcknowledgementLetterReceivedDay:
      req.body['date-s111-acknowledgement-letter-received-day'],

    dateS111AcknowledgementLetterReceivedMonth:
      req.body['date-s111-acknowledgement-letter-received-month'],

    dateS111AcknowledgementLetterReceivedYear:
      req.body['date-s111-acknowledgement-letter-received-year']
  };

  res.redirect('/version-48/uk-claims/resubmissions/a2064-s110-global-note');

});

router.get([/a2064-claim-for-reimbursement-history/], function (req, res) {

  const data = req.session.data['a2064-s110-global-note'] || {};

  res.render(
    'version-48/uk-claims/resubmissions/a2064-claim-for-reimbursement-history',
    {
      data
    }
  );

});

// ============================================================
// S110 GLOBAL NOTE - 65 YEARS AND OVER
// ============================================================

router.get([/a65-s110-global-note/], function(req, res) {

  const data =
    req.session.data['a65-s110-global-note'] || {};

  const dateCostPublished = {
    day: req.session.data['date-cost-published-day'],
    month: req.session.data['date-cost-published-month'],
    year: req.session.data['date-cost-published-year']
  };

  res.render(
    'version-48/uk-claims/resubmissions/a65-s110-global-note',
    {
      data,
      dateCostPublished
    }
  );

});

router.post([/a65-s110-global-note/], function (req, res) {

  req.session.data['a65-s110-global-note'] = {
    dateConversionLetterSentToMSDay:
      req.body['date-conversion-letter-sent-to-ms-day'],

    dateConversionLetterSentToMSMonth:
      req.body['date-conversion-letter-sent-to-ms-month'],

    dateConversionLetterSentToMSYear:
      req.body['date-conversion-letter-sent-to-ms-year'],

    conversionLetterSentToMSBy:
      req.body['conversion-letter-sent-to-ms-by'],

    dateConversionLetterSentToDHSC_Day:
      req.body['date-conversion-letter-sent-to-dhsc-day'],

    dateConversionLetterSentToDHSC_Month:
      req.body['date-conversion-letter-sent-to-dhsc-month'],

    dateConversionLetterSentToDHSC_Year:
      req.body['date-conversion-letter-sent-to-dhsc-year'],

    conversionLetterSentToDHSCBy:
      req.body['conversion-letter-sent-to-dhsc-by'],

    dateS111AcknowledgementLetterReceivedDay:
      req.body['date-s111-acknowledgement-letter-received-day'],

    dateS111AcknowledgementLetterReceivedMonth:
      req.body['date-s111-acknowledgement-letter-received-month'],

    dateS111AcknowledgementLetterReceivedYear:
      req.body['date-s111-acknowledgement-letter-received-year']
  };

  res.redirect('/version-48/uk-claims/resubmissions/a65-s110-global-note');

});

router.get([/a65-claim-for-reimbursement-history/], function (req, res) {

  const data = req.session.data['a65-s110-global-note'] || {};

  res.render(
    'version-48/uk-claims/resubmissions/a65-claim-for-reimbursement-history',
    {
      data
    }
  );

});

// ============================================================
// S112 CONTESTATION - 0 TO 19 YEARS
// ============================================================

router.post([/a019-add-s112-contestation/], function (req, res) {

  req.session.data['a019-global-coc-cla-imo-reference-debtor-liason-body'] =
    req.body['a019-global-coc-cla-imo-reference-debtor-liason-body'];

  req.session.data['a019-s112-reason-for-contestation'] =
    req.body['a019-s112-reason-for-contestation'];

  req.session.data['a019-revised-lump-sum'] =
    req.body['a019-revised-lump-sum'];

  req.session.data['date-a019-s112-contestation-sent-by-ms-day'] =
    req.body['date-a019-s112-contestation-sent-by-ms-day'];

  req.session.data['date-a019-s112-contestation-sent-by-ms-month'] =
    req.body['date-a019-s112-contestation-sent-by-ms-month'];

  req.session.data['date-a019-s112-contestation-sent-by-ms-year'] =
    req.body['date-a019-s112-contestation-sent-by-ms-year'];

  req.session.data['date-a019-s112-contestation-received-day'] =
    req.body['date-a019-s112-contestation-received-day'];

  req.session.data['date-a019-s112-contestation-received-month'] =
    req.body['date-a019-s112-contestation-received-month'];

  req.session.data['date-a019-s112-contestation-received-year'] =
    req.body['date-a019-s112-contestation-received-year'];

  res.redirect('/version-48/uk-claims/resubmissions/a019-s112-contestation-cya');
});

// Confirm S112 contestation 
router.post([/a019-s112-contestation-cya/], function (req, res) {

  req.session.data['a019-contestation-added'] = 'Yes';

  res.redirect('/version-48/uk-claims/resubmissions/confirmation-a019-contestation-added');
});

// Confirm S112 contestation 
router.post([/a019-create-s113-reply/], function (req, res) {

  // Store the Global RPY_COC_CLA_IMO reference creditor liaison body in the session
  req.session.data['a019-global-rpy-coc-cla-imo-reference-creditor-liason-body'] =
    req.body['a019-global-rpy-coc-cla-imo-reference-creditor-liason-body'];

  res.redirect('/version-48/uk-claims/resubmissions/a019-accept-contestation');
});

router.post([/a019-accept-contestation/], function (req, res) {

  // Store whether the contestation is accepted
  req.session.data['a019-accept-contestation'] =
    req.body['a019-accept-contestation'];

  // If the contestation is not accepted, store the reason
  if (req.body['a019-accept-contestation'] === 'No') {
    req.session.data['reason-for-not-accepting-a019-contestation-comments'] =
      req.body['reason-for-not-accepting-a019-contestation-comments'];
  } else {
    // Clear any previous reason if the user changes their answer to Yes
    delete req.session.data['reason-for-not-accepting-a019-contestation-comments'];
  }

  res.redirect('/version-48/uk-claims/resubmissions/a019-s113-reply-cya');
});

// Confirm S113 reply 
router.post([/a019-s113-reply-cya/], function (req, res) {

  req.session.data['a019-s113-created'] = 'Yes';

  res.redirect('/version-48/uk-claims/resubmissions/confirmation-a019-s113-reply-created');
});

// Add date S113 sent to the member state
router.post('/view-a019-contestation', function (req, res) {

  // Store the date the S113 reply was sent to the member state
  req.session.data['date-a019-s113-reply-sent-to-ms-day'] =
    req.body['date-a019-s113-reply-sent-to-ms-day'];

  req.session.data['date-a019-s113-reply-sent-to-ms-month'] =
    req.body['date-a019-s113-reply-sent-to-ms-month'];

  req.session.data['date-a019-s113-reply-sent-to-ms-year'] =
    req.body['date-a019-s113-reply-sent-to-ms-year'];

  // Store the name of the person who sent the S113
  req.session.data['a019-s113-sent-to-ms-by'] =
    req.body['a019-s113-sent-to-ms-by'];

  // Only mark as complete when ALL S113 sent details have been entered
  if (
    req.body['date-a019-s113-reply-sent-to-ms-day'] &&
    req.body['date-a019-s113-reply-sent-to-ms-month'] &&
    req.body['date-a019-s113-reply-sent-to-ms-year'] &&
    req.body['a019-s113-sent-to-ms-by']
  ) {
    req.session.data['a019-s113-sent-to-ms-date-added'] = 'Yes';
  } else {
    delete req.session.data['a019-s113-sent-to-ms-date-added'];
  }

  // Stay on the same page
  res.redirect('/version-48/uk-claims/resubmissions/view-a019-contestation');
});

router.get('/view-a019-contestation/', function (req, res) {
  res.render('version-48/uk-claims/resubmissions/view-a019-contestation');
});


// ============================================================
// S112 CONTESTATION - 20 TO 64 YEARS
// ============================================================

router.post([/a2064-add-s112-contestation/], function (req, res) {

  req.session.data['a2064-global-coc-cla-imo-reference-debtor-liason-body'] =
    req.body['a2064-global-coc-cla-imo-reference-debtor-liason-body'];

  req.session.data['a2064-s112-reason-for-contestation'] =
    req.body['a2064-s112-reason-for-contestation'];

  req.session.data['a2064-revised-lump-sum'] =
    req.body['a2064-revised-lump-sum'];

  req.session.data['date-a2064-s112-contestation-sent-by-ms-day'] =
    req.body['date-a2064-s112-contestation-sent-by-ms-day'];

  req.session.data['date-a2064-s112-contestation-sent-by-ms-month'] =
    req.body['date-a2064-s112-contestation-sent-by-ms-month'];

  req.session.data['date-a2064-s112-contestation-sent-by-ms-year'] =
    req.body['date-a2064-s112-contestation-sent-by-ms-year'];

  req.session.data['date-a2064-s112-contestation-received-day'] =
    req.body['date-a2064-s112-contestation-received-day'];

  req.session.data['date-a2064-s112-contestation-received-month'] =
    req.body['date-a2064-s112-contestation-received-month'];

  req.session.data['date-a2064-s112-contestation-received-year'] =
    req.body['date-a2064-s112-contestation-received-year'];

  res.redirect('/version-48/uk-claims/resubmissions/a2064-s112-contestation-cya');
});

// Confirm S112 contestation 
router.post([/a2064-s112-contestation-cya/], function (req, res) {

  req.session.data['a2064-contestation-added'] = 'Yes';

  res.redirect('/version-48/uk-claims/resubmissions/confirmation-a2064-contestation-added');
});

// Confirm S112 contestation 
router.post([/a2064-create-s113-reply/], function (req, res) {

  // Store the Global RPY_COC_CLA_IMO reference creditor liaison body in the session
  req.session.data['a2064-global-rpy-coc-cla-imo-reference-creditor-liason-body'] =
    req.body['a2064-global-rpy-coc-cla-imo-reference-creditor-liason-body'];

  res.redirect('/version-48/uk-claims/resubmissions/a2064-accept-contestation');
});

router.post([/a2064-accept-contestation/], function (req, res) {

  // Store whether the contestation is accepted
  req.session.data['a2064-accept-contestation'] =
    req.body['a2064-accept-contestation'];

  // If the contestation is not accepted, store the reason
  if (req.body['a2064-accept-contestation'] === 'No') {
    req.session.data['reason-for-not-accepting-a2064-contestation-comments'] =
      req.body['reason-for-not-accepting-a2064-contestation-comments'];
  } else {
    // Clear any previous reason if the user changes their answer to Yes
    delete req.session.data['reason-for-not-accepting-a2064-contestation-comments'];
  }

  res.redirect('/version-48/uk-claims/resubmissions/a2064-s113-reply-cya');
});

// Confirm S113 reply 
router.post([/a2064-s113-reply-cya/], function (req, res) {

  req.session.data['a2064-s113-created'] = 'Yes';

  res.redirect('/version-48/uk-claims/resubmissions/confirmation-a2064-s113-reply-created');
});

// Add date S113 sent to the member state
router.post('/view-a2064-contestation', function (req, res) {

  // Store the date the S113 reply was sent to the member state
  req.session.data['date-a2064-s113-reply-sent-to-ms-day'] =
    req.body['date-a2064-s113-reply-sent-to-ms-day'];

  req.session.data['date-a2064-s113-reply-sent-to-ms-month'] =
    req.body['date-a2064-s113-reply-sent-to-ms-month'];

  req.session.data['date-a2064-s113-reply-sent-to-ms-year'] =
    req.body['date-a2064-s113-reply-sent-to-ms-year'];

  // Store the name of the person who sent the S113
  req.session.data['a2064-s113-sent-to-ms-by'] =
    req.body['a2064-s113-sent-to-ms-by'];

  // Only mark as complete when ALL S113 sent details have been entered
  if (
    req.body['date-a2064-s113-reply-sent-to-ms-day'] &&
    req.body['date-a2064-s113-reply-sent-to-ms-month'] &&
    req.body['date-a2064-s113-reply-sent-to-ms-year'] &&
    req.body['a2064-s113-sent-to-ms-by']
  ) {
    req.session.data['a2064-s113-sent-to-ms-date-added'] = 'Yes';
  } else {
    delete req.session.data['a2064-s113-sent-to-ms-date-added'];
  }

  // Stay on the same page
  res.redirect('/version-48/uk-claims/resubmissions/view-a2064-contestation');
});

router.get('/view-a2064-contestation/', function (req, res) {
  res.render('version-48/uk-claims/resubmissions/view-a2064-contestation');
});

// ============================================================
// S112 CONTESTATION - 65 YEARS AND OVER
// ============================================================

router.post([/a65-add-s112-contestation/], function (req, res) {

  req.session.data['a65-global-coc-cla-imo-reference-debtor-liason-body'] =
    req.body['a65-global-coc-cla-imo-reference-debtor-liason-body'];

  req.session.data['a65-s112-reason-for-contestation'] =
    req.body['a65-s112-reason-for-contestation'];

  req.session.data['a65-revised-lump-sum'] =
    req.body['a65-revised-lump-sum'];

  req.session.data['date-a65-s112-contestation-sent-by-ms-day'] =
    req.body['date-a65-s112-contestation-sent-by-ms-day'];

  req.session.data['date-a65-s112-contestation-sent-by-ms-month'] =
    req.body['date-a65-s112-contestation-sent-by-ms-month'];

  req.session.data['date-a65-s112-contestation-sent-by-ms-year'] =
    req.body['date-a65-s112-contestation-sent-by-ms-year'];

  req.session.data['date-a65-s112-contestation-received-day'] =
    req.body['date-aa65-s112-contestation-received-day'];

  req.session.data['date-a65-s112-contestation-received-month'] =
    req.body['date-a65-s112-contestation-received-month'];

  req.session.data['date-a65-s112-contestation-received-year'] =
    req.body['date-a65-s112-contestation-received-year'];

  res.redirect('/version-48/uk-claims/resubmissions/a65-s112-contestation-cya');
});

// Confirm S112 contestation 
router.post([/a65-s112-contestation-cya/], function (req, res) {

  req.session.data['a65-contestation-added'] = 'Yes';

  res.redirect('/version-48/uk-claims/resubmissions/confirmation-a65-contestation-added');
});

// Confirm S112 contestation 
router.post([/a65-create-s113-reply/], function (req, res) {

  // Store the Global RPY_COC_CLA_IMO reference creditor liaison body in the session
  req.session.data['a65-global-rpy-coc-cla-imo-reference-creditor-liason-body'] =
    req.body['a65-global-rpy-coc-cla-imo-reference-creditor-liason-body'];

  res.redirect('/version-48/uk-claims/resubmissions/a65-accept-contestation');
});

router.post([/a65-accept-contestation/], function (req, res) {

  // Store whether the contestation is accepted
  req.session.data['a65-accept-contestation'] =
    req.body['a65-accept-contestation'];

  // If the contestation is not accepted, store the reason
  if (req.body['a65-accept-contestation'] === 'No') {
    req.session.data['reason-for-not-accepting-a65-contestation-comments'] =
      req.body['reason-for-not-accepting-a65-contestation-comments'];
  } else {
    // Clear any previous reason if the user changes their answer to Yes
    delete req.session.data['reason-for-not-accepting-a65-contestation-comments'];
  }

  res.redirect('/version-48/uk-claims/resubmissions/a65-s113-reply-cya');
});

// Confirm S113 reply 
router.post([/a65-s113-reply-cya/], function (req, res) {

  req.session.data['a65-s113-created'] = 'Yes';

  res.redirect('/version-48/uk-claims/resubmissions/confirmation-a65-s113-reply-created');
});

// Add date S113 sent to the member state
router.post('/view-a65-contestation', function (req, res) {

  // Store the date the S113 reply was sent to the member state
  req.session.data['date-a65-s113-reply-sent-to-ms-day'] =
    req.body['date-a65-s113-reply-sent-to-ms-day'];

  req.session.data['date-a65-s113-reply-sent-to-ms-month'] =
    req.body['date-a65-s113-reply-sent-to-ms-month'];

  req.session.data['date-a65-s113-reply-sent-to-ms-year'] =
    req.body['date-a65-s113-reply-sent-to-ms-year'];

  // Store the name of the person who sent the S113
  req.session.data['a65-s113-sent-to-ms-by'] =
    req.body['a65-s113-sent-to-ms-by'];

  // Only mark as complete when ALL S113 sent details have been entered
  if (
    req.body['date-a65-s113-reply-sent-to-ms-day'] &&
    req.body['date-a65-s113-reply-sent-to-ms-month'] &&
    req.body['date-a65-s113-reply-sent-to-ms-year'] &&
    req.body['a65-s113-sent-to-ms-by']
  ) {
    req.session.data['a65-s113-sent-to-ms-date-added'] = 'Yes';
  } else {
    delete req.session.data['a65-s113-sent-to-ms-date-added'];
  }

  // Stay on the same page
  res.redirect('/version-48/uk-claims/resubmissions/view-a65-contestation');
});

router.get('/view-a65-contestation/', function (req, res) {
  res.render('version-48/uk-claims/resubmissions/view-a65-contestation');
});




// ///////////////////////////////////////////
// Average Cost Credit Notes
// ///////////////////////////////////////////

// Invoices used by the Average Cost Credit Note journey
const averageCostInvoiceRecords = [
  {
    invoiceId: '394829',
    entitlementId: '1029292',
    personRecordId: '2982824',
    firstName: 'Madeline',
    lastName: 'Fay',
    currentMonths: 7,
    currentAccountingPeriod: '06/02/2025 - 31/08/2025'
  },
  {
    invoiceId: '384211',
    entitlementId: '2929201',
    personRecordId: '4282892',
    firstName: 'Alexander',
    lastName: 'James',
    currentMonths: 7,
    currentAccountingPeriod: '01/01/2025 - 29/07/2025'
  }
];

// Default invoice used when a screen is viewed independently
const defaultAverageCostInvoiceId = '394829';

// Find an invoice, defaulting to Madeline Fay if no valid ID is supplied
function getAverageCostInvoice(data, invoiceId) {

  const requestedInvoiceId = String(
    invoiceId || data['invoice-id'] || defaultAverageCostInvoiceId
  );

  let invoice = averageCostInvoiceRecords.find(record =>
    record.invoiceId === requestedInvoiceId
  );

  // Fall back to Madeline Fay if the invoice ID is missing or invalid
  if (!invoice) {
    invoice = averageCostInvoiceRecords.find(record =>
      record.invoiceId === defaultAverageCostInvoiceId
    );
  }

  // Keep the session in sync with the invoice being viewed
  data['invoice-id'] = invoice.invoiceId;

  return invoice;
}

// Create a notification for the Average Cost credit note
function setAverageCostInvoiceNotification(data, invoice, status) {

  let title = 'Update complete';
  let message = '';

  if (status === 'Credited') {
    title = 'Invoice credited';
    message = `Invoice ${invoice.invoiceId} marked as credited`;
  }

  if (status === 'Contested') {
    title = 'Invoice contested';
    message = `Invoice ${invoice.invoiceId} marked as contested`;
  }

  if (status === 'S105 generated') {
    title = 'Success';
    message = 'S105 generated';
  }
  

  if (status === 'Invoices added') {
    title = 'Success';
    message = 'S105 generated';
  }

  data.averageCostCreditNoteNotification = {
    status: status,
    title: title,
    message: message
  };

}

// Calculate Average Cost credit note summary
function calculateAverageCostCreditNoteSummary(data) {

  const selectedInvoiceIds = (data.averageCostSelectedInvoiceIds || [])
    .map(String);

  const selectedInvoices = averageCostInvoiceRecords.filter(invoice =>
    selectedInvoiceIds.includes(String(invoice.invoiceId))
  );

  // Number of invoices included in the credit note
  const totalInvoiceCount = selectedInvoices.length;

  // Original number of months added to the credit note
  const totalCurrentMonths = selectedInvoices.reduce((total, invoice) => {
    return total + Number(invoice.currentMonths || 0);
  }, 0);

  // Retrieve invoice statuses and saved credit details
  const invoiceStatuses = data.averageCostInvoiceStatuses || {};
  const creditedInvoiceDetails =
    data.averageCostCreditedInvoiceDetails || {};

  // Check whether at least one invoice has been credited
  const hasCreditedInvoice = selectedInvoices.some(invoice =>
    invoiceStatuses[String(invoice.invoiceId)] === 'Credited'
  );

  // Calculate the total number of months actually credited
  const totalCreditedMonths = selectedInvoices.reduce((total, invoice) => {

  const invoiceId = String(invoice.invoiceId);

  // Only include invoices marked as Credited
  if (invoiceStatuses[invoiceId] !== 'Credited') {
    return total;
  }

  const details = creditedInvoiceDetails[invoiceId] || {};
  const partialCredit = details['partially-credit-invoice'];

  // No means the full invoice is credited
  if (partialCredit === 'No') {
    return total + Number(invoice.currentMonths || 0);
  }

  const savedMonths = details['total-number-of-months-to-credit'];

  // Use the saved number of months for a partial credit
  if (
    savedMonths !== undefined &&
    savedMonths !== '' &&
    Number.isFinite(Number(savedMonths))
  ) {
    return total + Number(savedMonths);
  }

  // Fallback for Madeline where no credit details were entered
  if (invoiceId === '394829') {
    return total + 3;
  }

  return total + Number(invoice.currentMonths || 0);

}, 0);

  return {
    selectedInvoices,
    totalInvoiceCount,
    totalCurrentMonths,
    totalCreditedMonths,
    hasCreditedInvoice
  };

}



// View Average Cost credit note summary
router.get([/credit-note-summary/], function(req, res) {

  const data = req.session.data;

  // Recalculate the summary using the latest invoice statuses
  const summary = calculateAverageCostCreditNoteSummary(data);

  // Keep the totals available in the session
  data.averageCostTotalInvoiceCount = summary.totalInvoiceCount;
  data.averageCostTotalCurrentMonths = summary.totalCurrentMonths;
  data.averageCostTotalCreditedMonths = summary.totalCreditedMonths;

  // Default the summary to read-only when first opened
  if (data['credit-note-summary-editing'] === undefined) {
    data['credit-note-summary-editing'] = 'no';
}

  res.render(
    'version-48/uk-claims/resubmissions/credit-note-summary',
    {
      data: data,
      totalInvoicesCount: summary.totalInvoiceCount,
      totalMonthsAdded: summary.totalCurrentMonths,
      totalMonthsCredited: summary.totalCreditedMonths,
      hasCreditedInvoice: summary.hasCreditedInvoice
    }
  );

});

// Edit and save credit note summary
router.post([/credit-note-summary/], function (req, res) {
  const data = req.session.data;

  if (data.action === 'editCreditNoteSummary') {

    // Enable the summary fields for editing
    data['credit-note-summary-editing'] = 'yes';

  } else if (data.action === 'saveCreditNoteSummary') {

    // Combine the S105 sent date into DD/MM/YYYY format
    const sentDay = data['date-s105-sent-to-ms-day'] || '';
    const sentMonth = data['date-s105-sent-to-ms-month'] || '';
    const sentYear = data['date-s105-sent-to-ms-year'] || '';

    if (sentDay && sentMonth && sentYear) {
      data['date-s105-sent-to-ms'] = `${sentDay}/${sentMonth}/${sentYear}`;
    }

    // Combine the S105 delivered date into DD/MM/YYYY format
    const deliveredDay = data['date-s105-delivered-to-ms-day'] || '';
    const deliveredMonth = data['date-s105-delivered-to-ms-month'] || '';
    const deliveredYear = data['date-s105-delivered-to-ms-year'] || '';

    if (deliveredDay && deliveredMonth && deliveredYear) {
      data['date-s105-delivered-to-ms'] = `${deliveredDay}/${deliveredMonth}/${deliveredYear}`;
    }

    // Disable editing after saving
    data['credit-note-summary-editing'] = 'no';

  }

  res.redirect('credit-note-summary');
});


// View Average Cost credit notes
router.get([/credit-notes/], function(req, res) {

  const data = req.session.data;

  // Determine credit note status
  if (data.averageCostCreditNoteCreated === 'yes') {

    const summary = calculateAverageCostCreditNoteSummary(data);

    const s105Generated =
      String(data['s105-generated'] || '').toLowerCase() === 'yes';

    const s105SentToMS =
      data['date-s105-sent-to-ms'] &&
      data['s105-sent-to-ms-by'] &&
      String(data['s105-sent-to-ms-by']).trim() !== '';

    if (s105SentToMS) {

      data.averageCostCreditNoteStatus = 'credit-note-sent-to-ms';

    } else if (s105Generated) {

      data.averageCostCreditNoteStatus = 'credit-note-ready-to-send';

    } else if (summary.hasCreditedInvoice) {

      data.averageCostCreditNoteStatus = 'credit-note-in-progress';

    } else {

      data.averageCostCreditNoteStatus = 'to-review';

    }

  }

  // Show the notification once, then remove it from session data
  const showInvoicesAddedNotification =
    data.averageCostCreditNoteNotification &&
    data.averageCostCreditNoteNotification.status === 'Invoices added';

  if (showInvoicesAddedNotification) {
    delete data.averageCostCreditNoteNotification;
  }

  res.render(
    'version-48/uk-claims/resubmissions/credit-notes',
    {
      data: data,
      showInvoicesAddedNotification: showInvoicesAddedNotification,
      notification: showInvoicesAddedNotification
        ? {
            title: 'Success',
            message: 'Selected invoices added to credit note.'
          }
        : null
    }
  );

});

// Add invoices to Average Cost credit note
router.post([/add-invoices-to-credit-note/], function(req, res) {

  const data = req.session.data;

  // Retrieve selected invoice IDs
  let selectedInvoiceIds = req.body.selectedInvoices || [];

  if (!Array.isArray(selectedInvoiceIds)) {
    selectedInvoiceIds = [selectedInvoiceIds];
  }

  // Remove duplicates and validate invoice IDs
  selectedInvoiceIds = [...new Set(selectedInvoiceIds.map(String))].filter(id =>
    averageCostInvoiceRecords.some(invoice => invoice.invoiceId === id)
  );

  // Store selected invoices
  data.averageCostSelectedInvoiceIds = selectedInvoiceIds;

  // Calculate invoice totals
  const summary = calculateAverageCostCreditNoteSummary(data);

  data.averageCostTotalInvoiceCount = summary.totalInvoiceCount;
  data.averageCostTotalCurrentMonths = summary.totalCurrentMonths;

  // Continue to confirmation page
  return res.redirect(
    '/version-48/uk-claims/resubmissions/confirm-invoices-added-to-credit-note'
  );

});


// Confirm invoices added to Average Cost credit note (S105)
router.post([/confirm-invoices-added-to-credit-note/], function(req, res) {

  const data = req.session.data;

  // Retrieve selected invoice IDs
  let selectedInvoiceIds = req.body.selectedInvoices || [];

  if (!Array.isArray(selectedInvoiceIds)) {
    selectedInvoiceIds = [selectedInvoiceIds];
  }

  // Remove duplicates and validate invoice IDs
  selectedInvoiceIds = [...new Set(selectedInvoiceIds.map(String))].filter(id =>
    averageCostInvoiceRecords.some(invoice => invoice.invoiceId === id)
  );

  // Store selected invoices
  data.averageCostSelectedInvoiceIds = selectedInvoiceIds;

  // Calculate invoice totals
  const summary = calculateAverageCostCreditNoteSummary(data);

  // Return to invoice selection if no invoices have been selected
  if (summary.totalInvoiceCount === 0) {
    return res.redirect(
      '/version-48/uk-claims/resubmissions/add-invoices-to-credit-note'
    );
  }

  // Store credit note totals
  data.averageCostTotalInvoiceCount = summary.totalInvoiceCount;
  data.averageCostTotalCurrentMonths = summary.totalCurrentMonths;

  // Mark the S105 credit note as created
  data.averageCostCreditNoteCreated = 'yes';
  data.averageCostCreditNoteStatus = 'invoices-added-to-credit-note';

  // Show the credit note created notification
  data.showInvoicesAddedNotification = true;

  // Redirect to Credit notes
  return res.redirect(
    '/version-48/uk-claims/resubmissions/credit-notes'
  );

});


// Invoices included in credit note
router.get([/invoices-within-credit-note/], function(req, res) {

  const data = req.session.data;
  const notification = data.averageCostCreditNoteNotification;

  // Clear notification after retrieving it
  delete data.averageCostCreditNoteNotification;

  const summary = calculateAverageCostCreditNoteSummary(data);

  data.averageCostTotalInvoiceCount = summary.totalInvoiceCount;
  data.averageCostTotalCurrentMonths = summary.totalCurrentMonths;

  // -----------------------------------------
  // Date helper functions
  // -----------------------------------------

  function parseDate(value) {

    if (!value) return null;

    const parts = String(value).trim().split(/[/-]/);

    if (parts.length !== 3) return null;

    let day;
    let month;
    let year;

    if (parts[0].length === 4) {
      year = Number(parts[0]);
      month = Number(parts[1]);
      day = Number(parts[2]);
    } else {
      day = Number(parts[0]);
      month = Number(parts[1]);
      year = Number(parts[2]);
    }

    const date = new Date(year, month - 1, day);

    if (
      date.getFullYear() !== year ||
      date.getMonth() !== month - 1 ||
      date.getDate() !== day
    ) {
      return null;
    }

    return date;
  }

  function formatDate(date) {

    if (!date || isNaN(date.getTime())) return '';

    const day = String(date.getDate()).padStart(2, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const year = date.getFullYear();

    return `${day}/${month}/${year}`;
  }

  function addOneDay(date) {

    const result = new Date(date);
    result.setDate(result.getDate() + 1);

    return result;
  }

  function addMonths(date, months) {

    const result = new Date(date);
    const originalDay = result.getDate();

    result.setDate(1);
    result.setMonth(result.getMonth() + months);

    const lastDayOfMonth = new Date(
      result.getFullYear(),
      result.getMonth() + 1,
      0
    ).getDate();

    result.setDate(Math.min(originalDay, lastDayOfMonth));

    return result;
  }

  function getSavedDate(details, fieldName) {

    // First try the combined date
    const combinedDate = parseDate(details[fieldName]);

    if (combinedDate) {
      return combinedDate;
    }

    // Otherwise use the individual date fields
    const day = details[`${fieldName}-day`];
    const month = details[`${fieldName}-month`];
    const year = details[`${fieldName}-year`];

    if (!day || !month || !year) {
      return null;
    }

    return parseDate(
      `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`
    );
  }

  // -----------------------------------------
  // Retrieve invoice statuses and details
  // -----------------------------------------

  const invoiceStatuses =
    data.averageCostInvoiceStatuses || {};

  const creditedInvoiceDetails =
    data.averageCostCreditedInvoiceDetails || {};

  // -----------------------------------------
  // Build invoice list
  // -----------------------------------------

  const invoices = summary.selectedInvoices.map(invoice => {

    const invoiceId = String(invoice.invoiceId);

    const status = invoiceStatuses[invoiceId] || '';

    const creditDetails =
      creditedInvoiceDetails[invoiceId] || {};

    const invoiceWithDetails = {
      ...invoice,
      status: status
    };

    // Only display Previous and Remaining
    // once the invoice has been marked Credited
    if (status === 'Credited') {

      // -----------------------------------------
      // Previous values
      // -----------------------------------------

      const previousMonths =
        Number(invoice.currentMonths) || 0;

      invoiceWithDetails.previousMonths = previousMonths;

      invoiceWithDetails.previousAccountingPeriod =
        invoice.currentAccountingPeriod;

      // -----------------------------------------
      // Retrieve saved credit details
      // -----------------------------------------

      const partialCreditAnswer = String(
        creditDetails['partially-credit-invoice'] || ''
      ).trim().toLowerCase();

      const creditedMonthsValue =
        creditDetails['total-number-of-months-to-credit'];

      const creditedMonths = Number(creditedMonthsValue);

      const creditedStartDate = getSavedDate(
        creditDetails,
        'start-date-accounting-period-to-credit'
      );

      const creditedEndDate = getSavedDate(
        creditDetails,
        'end-date-accounting-period-to-credit'
      );

      // -----------------------------------------
      // Partial credit
      // -----------------------------------------

      const hasEnteredCreditDetails =
        partialCreditAnswer === 'yes' &&
        creditedMonthsValue !== undefined &&
        creditedMonthsValue !== '' &&
        Number.isFinite(creditedMonths) &&
        creditedMonths > 0;

      if (hasEnteredCreditDetails) {

        // Calculate remaining months
        const remainingMonths = Math.max(
          0,
          previousMonths - creditedMonths
        );

        invoiceWithDetails.remainingMonths =
          remainingMonths;

        // Get original accounting period
        const originalPeriodParts =
          invoice.currentAccountingPeriod.split(' - ');

        const originalStartDate =
          originalPeriodParts.length === 2
            ? parseDate(originalPeriodParts[0])
            : null;

        const originalEndDate =
          originalPeriodParts.length === 2
            ? parseDate(originalPeriodParts[1])
            : null;

        // Use entered dates where available.
        // If the end date is missing, calculate it
        // using the original start date and months credited.
        let effectiveCreditEndDate = creditedEndDate;

        if (!effectiveCreditEndDate && originalStartDate) {

          const creditStartDate =
            creditedStartDate || originalStartDate;

          effectiveCreditEndDate = addMonths(
            creditStartDate,
            creditedMonths
          );

          effectiveCreditEndDate.setDate(
            effectiveCreditEndDate.getDate() - 1
          );

        }

        // -----------------------------------------
        // Remaining accounting period
        // -----------------------------------------

        if (remainingMonths === 0) {

          invoiceWithDetails.remainingAccountingPeriod =
            'Fully credited';

        } else if (
          effectiveCreditEndDate &&
          originalEndDate
        ) {

          const remainingStartDate = addOneDay(
            effectiveCreditEndDate
          );

          invoiceWithDetails.remainingAccountingPeriod =
            remainingStartDate <= originalEndDate
              ? `${formatDate(remainingStartDate)} - ${formatDate(originalEndDate)}`
              : 'Fully credited';

        } else {

          invoiceWithDetails.remainingAccountingPeriod =
            'Not available';

        }

        // Keep the credited period available if needed
        invoiceWithDetails.creditedAccountingPeriod =
          creditedStartDate && creditedEndDate
            ? `${formatDate(creditedStartDate)} - ${formatDate(creditedEndDate)}`
            : creditDetails['accounting-period-to-credit'] || '';

      }

      // -----------------------------------------
      // Full credit
      // -----------------------------------------

      else if (partialCreditAnswer === 'no') {

        invoiceWithDetails.remainingMonths = 0;

        invoiceWithDetails.remainingAccountingPeriod =
          'Fully credited';

      }

      // -----------------------------------------
      // No credit details entered
      // -----------------------------------------

      else {

        // Madeline's prototype default
        if (invoiceId === '394829') {

          invoiceWithDetails.remainingMonths = 4;

          invoiceWithDetails.remainingAccountingPeriod =
            '01/05/2025 - 31/08/2025';

        } else {

          invoiceWithDetails.remainingMonths = 0;

          invoiceWithDetails.remainingAccountingPeriod =
            'Fully credited';

        }

      }

    }

    return invoiceWithDetails;

  });

  // -----------------------------------------
  // Check whether all invoices are credited
  // -----------------------------------------

  const allInvoicesCredited =
    invoices.length > 0 &&
    invoices.every(invoice => invoice.status === 'Credited');

  // -----------------------------------------
  // Render page
  // -----------------------------------------

  res.render(
    'version-48/uk-claims/resubmissions/invoices-within-credit-note',
    {
      data,
      notification,
      invoices,
      allInvoicesCredited
    }
  );

});


// View individual invoice details
router.get([/credit-note-invoice/], function(req, res) {

  const data = req.session.data;

  const invoice = getAverageCostInvoice(
    data,
    req.query['invoice-id']
  );

  res.render(
    'version-48/uk-claims/resubmissions/credit-note-invoice',
    {
      data: data,
      invoice: invoice
    }
  );

});


// Do you want to partially credit the invoice?
router.post([/partially-credit-invoice/], function(req, res) {

  const data = req.session.data;

  const invoice = getAverageCostInvoice(
    data,
    req.body['invoice-id'] || data['invoice-id']
  );

  const invoiceId = String(invoice.invoiceId);

  data.averageCostCreditedInvoiceDetails =
    data.averageCostCreditedInvoiceDetails || {};

  data.averageCostCreditedInvoiceDetails[invoiceId] =
    data.averageCostCreditedInvoiceDetails[invoiceId] || {};

  const invoiceDetails =
    data.averageCostCreditedInvoiceDetails[invoiceId];

  const answer = String(
    req.body['partially-credit-invoice'] || ''
  );

  invoiceDetails['partially-credit-invoice'] = answer;

  // Keep the current invoice ID in the session
  data['invoice-id'] = invoiceId;

  if (answer === 'Yes') {

    return res.redirect(
      '/version-48/uk-claims/resubmissions/enter-months-to-credit'
    );

  }

  // No means the entire invoice is being credited.
  // Clear any previously entered partial-credit values.
  delete invoiceDetails['total-number-of-months-to-credit'];
  delete invoiceDetails['start-date-accounting-period-to-credit-day'];
  delete invoiceDetails['start-date-accounting-period-to-credit-month'];
  delete invoiceDetails['start-date-accounting-period-to-credit-year'];
  delete invoiceDetails['end-date-accounting-period-to-credit-day'];
  delete invoiceDetails['end-date-accounting-period-to-credit-month'];
  delete invoiceDetails['end-date-accounting-period-to-credit-year'];
  delete invoiceDetails['start-date-accounting-period-to-credit'];
  delete invoiceDetails['end-date-accounting-period-to-credit'];
  delete invoiceDetails['accounting-period-to-credit'];

  return res.redirect(
    '/version-48/uk-claims/resubmissions/reason-for-crediting-invoice'
  );

});


// Enter accounting period and months to credit
router.get([/enter-months-to-credit/], function(req, res) {

  const data = req.session.data;

  const invoice = getAverageCostInvoice(
    data,
    req.query['invoice-id'] || data['invoice-id']
  );

  const invoiceId = String(invoice.invoiceId);

  data.averageCostCreditedInvoiceDetails =
    data.averageCostCreditedInvoiceDetails || {};

  const invoiceDetails =
    data.averageCostCreditedInvoiceDetails[invoiceId] || {};

  // Restore previously entered values into the session
  data['total-number-of-months-to-credit'] =
    invoiceDetails['total-number-of-months-to-credit'] || '';

  data['start-date-accounting-period-to-credit-day'] =
    invoiceDetails['start-date-accounting-period-to-credit-day'] || '';

  data['start-date-accounting-period-to-credit-month'] =
    invoiceDetails['start-date-accounting-period-to-credit-month'] || '';

  data['start-date-accounting-period-to-credit-year'] =
    invoiceDetails['start-date-accounting-period-to-credit-year'] || '';

  data['end-date-accounting-period-to-credit-day'] =
    invoiceDetails['end-date-accounting-period-to-credit-day'] || '';

  data['end-date-accounting-period-to-credit-month'] =
    invoiceDetails['end-date-accounting-period-to-credit-month'] || '';

  data['end-date-accounting-period-to-credit-year'] =
    invoiceDetails['end-date-accounting-period-to-credit-year'] || '';

  res.render(
    'version-48/uk-claims/resubmissions/enter-months-to-credit',
    {
      data: data,
      invoice: invoice
    }
  );

});


// Save accounting period and months to credit
router.post([/enter-months-to-credit/], function(req, res) {

  const data = req.session.data;

  const invoice = getAverageCostInvoice(
    data,
    req.body['invoice-id'] || data['invoice-id']
  );

  const invoiceId = String(invoice.invoiceId);

  data['invoice-id'] = invoiceId;

  data.averageCostCreditedInvoiceDetails =
    data.averageCostCreditedInvoiceDetails || {};

  data.averageCostCreditedInvoiceDetails[invoiceId] =
    data.averageCostCreditedInvoiceDetails[invoiceId] || {};

  const invoiceDetails =
    data.averageCostCreditedInvoiceDetails[invoiceId];

  // Read submitted values, falling back to session data
  function getValue(key) {
    if (
      req.body[key] !== undefined &&
      req.body[key] !== ''
    ) {
      return String(req.body[key]);
    }

    if (
      data[key] !== undefined &&
      data[key] !== ''
    ) {
      return String(data[key]);
    }

    return '';
  }

  // -----------------------------------------
  // Number of months to credit
  // -----------------------------------------

  const totalMonths = getValue(
    'total-number-of-months-to-credit'
  );

  invoiceDetails['total-number-of-months-to-credit'] =
    totalMonths;

  // -----------------------------------------
  // Start date
  // -----------------------------------------

  const startDay = getValue(
    'start-date-accounting-period-to-credit-day'
  );

  const startMonth = getValue(
    'start-date-accounting-period-to-credit-month'
  );

  const startYear = getValue(
    'start-date-accounting-period-to-credit-year'
  );

  invoiceDetails['start-date-accounting-period-to-credit-day'] =
    startDay;

  invoiceDetails['start-date-accounting-period-to-credit-month'] =
    startMonth;

  invoiceDetails['start-date-accounting-period-to-credit-year'] =
    startYear;

  const startDate =
    startDay && startMonth && startYear
      ? `${startDay.padStart(2, '0')}/${startMonth.padStart(2, '0')}/${startYear}`
      : '';

  invoiceDetails['start-date-accounting-period-to-credit'] =
    startDate;

  // -----------------------------------------
  // End date
  // -----------------------------------------

  const endDay = getValue(
    'end-date-accounting-period-to-credit-day'
  );

  const endMonth = getValue(
    'end-date-accounting-period-to-credit-month'
  );

  const endYear = getValue(
    'end-date-accounting-period-to-credit-year'
  );

  invoiceDetails['end-date-accounting-period-to-credit-day'] =
    endDay;

  invoiceDetails['end-date-accounting-period-to-credit-month'] =
    endMonth;

  invoiceDetails['end-date-accounting-period-to-credit-year'] =
    endYear;

  const endDate =
    endDay && endMonth && endYear
      ? `${endDay.padStart(2, '0')}/${endMonth.padStart(2, '0')}/${endYear}`
      : '';

  invoiceDetails['end-date-accounting-period-to-credit'] =
    endDate;

  // -----------------------------------------
  // Complete accounting period
  // -----------------------------------------

  invoiceDetails['accounting-period-to-credit'] =
    startDate && endDate
      ? `${startDate} - ${endDate}`
      : '';

  return res.redirect(
    '/version-48/uk-claims/resubmissions/reason-for-crediting-invoice'
  );

});


// Enter reason for crediting Average Cost invoice
router.get([/reason-for-crediting-invoice/], function(req, res) {

  const data = req.session.data;

  const invoice = getAverageCostInvoice(data);

  const invoiceId = invoice.invoiceId;

  // Retrieve saved details for this invoice
  data.averageCostCreditedInvoiceDetails = data.averageCostCreditedInvoiceDetails || {};

  data.averageCostCreditedInvoiceDetails[invoiceId] = data.averageCostCreditedInvoiceDetails[invoiceId] || {};

  const invoiceDetails = data.averageCostCreditedInvoiceDetails[invoiceId];

  // Determine which accounting period and months to display
  let accountingPeriodToCredit = invoice.currentAccountingPeriod;
  let monthsToCredit = invoice.currentMonths;

  if (invoiceDetails['partially-credit-invoice'] === 'Yes') {

    accountingPeriodToCredit =
      invoiceDetails['accounting-period-to-credit'] || '06/02/2025 - 30/04/2025';

    monthsToCredit =
      invoiceDetails['total-number-of-months-to-credit'] || '3';

  }

  // Pass the calculated values to the template
  res.render(
    'version-48/uk-claims/resubmissions/reason-for-crediting-invoice',
    {
      data: data,
      invoice: invoice,
      accountingPeriodToCredit: accountingPeriodToCredit,
      monthsToCredit: monthsToCredit
    }
  );

});


// Save reason for crediting Average Cost invoice
router.post([/reason-for-crediting-invoice/], function(req, res) {

  const data = req.session.data;

  const invoice = getAverageCostInvoice(
    data,
    req.body['invoice-id']
  );

  const invoiceId = invoice.invoiceId;

  data.averageCostCreditedInvoiceDetails = data.averageCostCreditedInvoiceDetails || {};

  data.averageCostCreditedInvoiceDetails[invoiceId] = data.averageCostCreditedInvoiceDetails[invoiceId] || {};

  const invoiceDetails = data.averageCostCreditedInvoiceDetails[invoiceId];

  invoiceDetails['reason-for-crediting-invoice'] = req.body['reason-for-crediting-invoice'] || '';

  res.redirect(
    '/version-48/uk-claims/resubmissions/cya-credit-invoice'
  );

});

// Pull through the input data onto the Average Cost CYA screen
router.get([/cya-credit-invoice/], function(req, res) {

  const data = req.session.data;

  const invoice = getAverageCostInvoice(
    data,
    req.query['invoice-id'] || data['invoice-id']
  );

  const invoiceId = String(invoice.invoiceId);

  data.averageCostCreditedInvoiceDetails =
    data.averageCostCreditedInvoiceDetails || {};

  const invoiceDetails =
    data.averageCostCreditedInvoiceDetails[invoiceId] || {};

  const partialCredit =
    invoiceDetails['partially-credit-invoice'] || 'No';

  let accountingPeriodToCredit =
    invoice.currentAccountingPeriod;

  let monthsToCredit = invoice.currentMonths;

  if (partialCredit === 'Yes') {

    accountingPeriodToCredit =
      invoiceDetails['accounting-period-to-credit'] || '';

    monthsToCredit =
      invoiceDetails['total-number-of-months-to-credit'] || '';

  }

  res.render(
    'version-48/uk-claims/resubmissions/cya-credit-invoice',
    {
      data,
      invoice,
      accountingPeriodToCredit,
      monthsToCredit
    }
  );

});


// Save CYA answers and mark the Average Cost invoice as credited
router.post([/cya-credit-invoice/], function(req, res) {

  const data = req.session.data;

  const invoice = getAverageCostInvoice(
    data,
    req.body['invoice-id'] || data['invoice-id']
  );

  const invoiceId = String(invoice.invoiceId);

  data['invoice-id'] = invoiceId;

  data.averageCostCreditedInvoiceDetails =
    data.averageCostCreditedInvoiceDetails || {};

  data.averageCostCreditedInvoiceDetails[invoiceId] =
    data.averageCostCreditedInvoiceDetails[invoiceId] || {};

  const invoiceDetails =
    data.averageCostCreditedInvoiceDetails[invoiceId];

  // Save reason if supplied
  invoiceDetails['reason-for-crediting-invoice'] =
    req.body['reason-for-crediting-invoice'] ||
    invoiceDetails['reason-for-crediting-invoice'] ||
    '';

  // Mark the correct invoice as credited
  data.averageCostInvoiceStatuses =
    data.averageCostInvoiceStatuses || {};

  data.averageCostInvoiceStatuses[invoiceId] = 'Credited';

  // Create notification
  setAverageCostInvoiceNotification(
    data,
    invoice,
    'Credited'
  );

  return res.redirect(
    '/version-48/uk-claims/resubmissions/invoices-within-credit-note'
  );

});


// Generate S105
router.post([/generate-s105/], function (req, res) {

  const data = req.session.data;
  const summary = calculateAverageCostCreditNoteSummary(data);

  const allInvoicesCredited =
    summary.selectedInvoices.length > 0 &&
    summary.selectedInvoices.every(invoice =>
      data.averageCostInvoiceStatuses &&
      data.averageCostInvoiceStatuses[invoice.invoiceId] === 'Credited'
    );

  if (allInvoicesCredited) {
  data['s105-generated'] = 'Yes';

  data.averageCostCreditNoteNotification = {
    status: 'S105 generated',
    title: 'Success',
    message: 'S105 generated',
    description: 'Download the S105 XML file from the Credit note documents tab to import into RINA.'
  };
}

  res.redirect('/version-48/uk-claims/resubmissions/invoices-within-credit-note');

});


// Add an S107 contestation //

// View S107 contestation details and workflow status
router.get([/s107-contestations/], function(req, res) {

  const data = req.session.data;

  // -----------------------------------------
  // Retrieve contested invoices and statuses
  // -----------------------------------------

  const contestedInvoices = data.s107ContestedInvoices || ['384211'];
  const invoiceStatuses = data.s107InvoiceStatuses || {};

  // -----------------------------------------
  // Check whether invoices have been reviewed
  // -----------------------------------------

  const anyInvoiceDecided = contestedInvoices.some(invoiceId =>
    invoiceStatuses[invoiceId] === 'Accepted' ||
    invoiceStatuses[invoiceId] === 'Rejected'
  );

  const allInvoicesReviewed = contestedInvoices.length > 0 &&
    contestedInvoices.every(invoiceId =>
      invoiceStatuses[invoiceId] === 'Accepted' ||
      invoiceStatuses[invoiceId] === 'Rejected'
    );

  // -----------------------------------------
  // Calculate overall S107 workflow status
  // -----------------------------------------

  if (
    data['date-s108-sent-to-ms'] &&
    data['s108-sent-to-ms-by']
  ) {

    data.s107WorkflowStatus = 'Complete';

  } else if (data['s108-created'] === 'Yes') {

    data.s107WorkflowStatus = 'Ready to send';

  } else if (anyInvoiceDecided) {

    data.s107WorkflowStatus = 'In progress';

  } else {

    data.s107WorkflowStatus = 'To review';

  }

  // -----------------------------------------
  // Original S105 credit note details
  // -----------------------------------------

  const summary = calculateAverageCostCreditNoteSummary(data);

  const totalInvoiceCount = summary.totalInvoiceCount || 3;
  const totalCreditedMonths = summary.totalCreditedMonths || 0;

  const dateS105SentToMS =
    data['date-s105-sent-to-ms'] || '17/12/2026';

  // -----------------------------------------
  // S107 contestation details
  // -----------------------------------------

  const dateS107ContestationReceived =
    data['date-s107-contestation-received'] || '18/12/2026';

  const dateOnS107ContestationLetter =
    data['date-on-s107-contestation-letter'] || '18/12/2026';

  const s107NumberOfContestedInvoices =
    data['s107-number-of-contested-invoices'] || 1;

  const rawContestedMonths = String(
    data['s107-months-contested'] || '2'
  ).replace(/[£,]/g, '');

  const contestedMonths = parseFloat(rawContestedMonths);

  const s107MonthsContested = Number.isFinite(contestedMonths)
    ? contestedMonths
    : 2;

  // -----------------------------------------
  // Render S107 contestation overview
  // -----------------------------------------

  res.render('version-48/uk-claims/resubmissions/s107-contestations', {
  data,
  contestedInvoices,
  invoiceStatuses,
  allInvoicesReviewed,
  totalInvoiceCount,
  totalCreditedMonths,
  dateS105SentToMS,
  dateS107ContestationReceived,
  dateOnS107ContestationLetter,
  s107NumberOfContestedInvoices,
  s107MonthsContested,
  s107WorkflowStatus: data.s107WorkflowStatus
});

});


// Add new S107 contestation
router.post([/add-s107-contestation/], function(req, res) {

  const data = req.session.data;

  // Date S107 contestation received
  const s107ReceivedDay =
    req.body['date-s107-contestation-received-day'];

  const s107ReceivedMonth =
    req.body['date-s107-contestation-received-month'];

  const s107ReceivedYear =
    req.body['date-s107-contestation-received-year'];

  const dateS107ContestationReceived =
    s107ReceivedDay && s107ReceivedMonth && s107ReceivedYear
      ? `${s107ReceivedDay}/${s107ReceivedMonth}/${s107ReceivedYear}`
      : '18/12/2026';

  data['date-s107-contestation-received'] =
    dateS107ContestationReceived;


  // Date on S107 contestation letter
  const s107LetterDay =
    req.body['date-on-s107-contestation-letter-day'];

  const s107LetterMonth =
    req.body['date-on-s107-contestation-letter-month'];

  const s107LetterYear =
    req.body['date-on-s107-contestation-letter-year'];

  const dateS107ContestationLetter =
    s107LetterDay && s107LetterMonth && s107LetterYear
      ? `${s107LetterDay}/${s107LetterMonth}/${s107LetterYear}`
      : '18/12/2026';

  data['date-on-s107-contestation-letter'] =
    dateS107ContestationLetter;


  // Store the number of contested invoices
  data['s107-number-of-contested-invoices'] =
    req.body['s107-number-of-contested-invoices'];


  // Store the number of months contested
  data['s107-months-contested'] =
    req.body['s107-months-contested'];


  // Redirect to upload S107
  res.redirect(
    '/version-48/uk-claims/resubmissions/upload-s107'
  );

});

// Upload the S107 XML file
router.post([/upload-s107/], function(req, res) {

  // Redirect to check the uploaded file is correct
  res.redirect('/version-48/uk-claims/resubmissions/check-s107-upload');
});

// Check the uploaded file is correct
router.post([/check-s107-upload/], function(req, res) {

  // Redirect to Uploading screen
  res.redirect('/version-48/uk-claims/resubmissions/pause-uploading-s107-invoices');
});

// Check the uploaded file is correct
router.post([/pause-uploading-s107-invoices/], function(req, res) {

  // Redirect to Uploading screen
  res.redirect('/version-48/uk-claims/resubmissions/confirm-contested-invoices');
});

// Confirm contested invoices
router.post([/confirm-contested-invoices/], function(req, res) {

  const data = req.session.data;

  data['add-new-s107'] = 'yes';

  // Alexander's invoice ID
  const invoiceId = '384211';

  // Record the invoice included in this S107
  data.s107ContestedInvoices = [invoiceId];

  // Record contested months
  data.s107ContestedMonths = data.s107ContestedMonths || {};
  data.s107ContestedMonths[invoiceId] = 2;

  // Set initial contestation status
  data.s107InvoiceStatuses = data.s107InvoiceStatuses || {};
  data.s107InvoiceStatuses[invoiceId] = 'Contested';

  // Store contestation details
  data.s107InvoiceDetails = data.s107InvoiceDetails || {};

  data.s107InvoiceDetails[invoiceId] = {
    contestedMonths: 2,
    decision: '',
    remainingMonths: 7,
    reasonForRejection: ''
  };

  data['invoice-contested'] = 'yes';
  data.creditNoteStatus = 's107-received';

  res.redirect(
    '/version-48/uk-claims/resubmissions/confirmation-s107-added'
  );

});

// Review contested invoices
router.post([/confirmation-s107-added/], function(req, res) {

  // Redirect to the confirmation screen
  res.redirect('/version-48/uk-claims/resubmissions/invoices-in-s107-contestation');
});

// View invoices in S107 contestation and save acceptance
router.get([/invoices-in-s107-contestation/], function(req, res) {

  const data = req.session.data;

  // Identify selected invoice
  const invoiceId = String(
    req.query['invoice-id'] || '384211'
  );

  // -----------------------------------------
  // Save acceptance
  // -----------------------------------------

  data.s107InvoiceStatuses = data.s107InvoiceStatuses || {};
  data.s107InvoiceDetails = data.s107InvoiceDetails || {};

  if (req.query['invoice-accepted'] === 'yes') {

    const details = data.s107InvoiceDetails[invoiceId] || {};

    data.s107InvoiceStatuses[invoiceId] = 'Accepted';

    data.s107InvoiceDetails[invoiceId] = {
      ...details,
      contestedMonths: 2,
      decision: 'Accepted',
      remainingMonths: 5,
      reasonForRejection: ''
    };

  }

  // -----------------------------------------
  // Retrieve contested invoices and statuses
  // -----------------------------------------

  const contestedInvoices = data.s107ContestedInvoices || ['384211'];
  const invoiceStatuses = data.s107InvoiceStatuses;

  const allInvoicesReviewed = contestedInvoices.length > 0 &&
    contestedInvoices.every(id =>
      invoiceStatuses[id] === 'Accepted' ||
      invoiceStatuses[id] === 'Rejected'
    );

  const anyInvoiceDecided = contestedInvoices.some(id =>
    invoiceStatuses[id] === 'Accepted' ||
    invoiceStatuses[id] === 'Rejected'
  );

  // -----------------------------------------
  // Calculate workflow status
  // -----------------------------------------

  if (data['date-s108-sent-to-ms'] && data['s108-sent-to-ms-by']) {
    data.s107WorkflowStatus = 'Complete';

  } else if (data['s108-created'] === 'Yes') {
    data.s107WorkflowStatus = 'Ready to send';

  } else if (anyInvoiceDecided) {
    data.s107WorkflowStatus = 'In progress';

  } else {
    data.s107WorkflowStatus = 'To review';
  }

  // -----------------------------------------
  // Render invoices
  // -----------------------------------------

  res.render(
    'version-48/uk-claims/resubmissions/invoices-in-s107-contestation',
    {
      data,
      contestedInvoices,
      invoiceStatuses,
      allInvoicesReviewed,
      s107WorkflowStatus: data.s107WorkflowStatus
    }
  );

});

// Accept S107 contestation
router.get([/accept-s107-contestation/], function(req, res) {

  const data = req.session.data;
  const invoiceId = String(req.query['invoice-id'] || '384211');

  data.averageCostS107InvoiceStatuses =
    data.averageCostS107InvoiceStatuses || {};

  data.averageCostContestationDetails =
    data.averageCostContestationDetails || {};

  const details =
    data.averageCostContestationDetails[invoiceId] || {};

  data.averageCostS107InvoiceStatuses[invoiceId] = 'Accepted';

  data.averageCostContestationDetails[invoiceId] = {
    ...details,
    contestedMonths: 2,
    decision: 'Accepted',
    remainingMonths: 5,
    reasonForRejection: ''
  };

  res.redirect(
    '/version-48/uk-claims/resubmissions/invoices-within-s107-contestation'
  );

});

// Enter reason for rejecting S107 contestation
router.post([/reason-for-rejecting-s107-contestation/], function(req, res) {

  const data = req.session.data;

  const invoiceId = String(
    req.body['invoice-id'] ||
    data['s107-current-invoice-id'] ||
    '384211'
  );

  data['s107-current-invoice-id'] = invoiceId;

  data.s107InvoiceDetails = data.s107InvoiceDetails || {};
  data.s107InvoiceDetails[invoiceId] =
    data.s107InvoiceDetails[invoiceId] || {};

  const rejectionReason =
    req.body['reason-for-rejecting-contestation'];

  if (rejectionReason !== undefined) {

    data.s107InvoiceDetails[invoiceId].reasonForRejection =
      rejectionReason;

    data['s107-reason-for-rejecting-contestation'] =
      rejectionReason;

  }

  res.redirect(
    '/version-48/uk-claims/resubmissions/cya-reject-s107-contestation'
  );

});

// Display S107 rejection check-your-answers
router.get([/cya-reject-s107-contestation/], function(req, res) {

  const data = req.session.data;

  const invoiceId =
    data['s107-current-invoice-id'] || '384211';

  data.s107InvoiceDetails = data.s107InvoiceDetails || {};
  data.s107InvoiceDetails[invoiceId] =
    data.s107InvoiceDetails[invoiceId] || {};

  res.render(
    'version-48/uk-claims/resubmissions/cya-reject-s107-contestation',
    {
      data,
      invoiceId,
      rejectionReason:
        data.s107InvoiceDetails[invoiceId].reasonForRejection || ''
    }
  );

});

// Confirm rejection of S107 contestation
router.post([/cya-reject-s107-contestation/], function(req, res) {

  const data = req.session.data;

  const invoiceId =
    data['s107-current-invoice-id'] || '384211';

  const rejectionReason =
    data.s107InvoiceDetails?.[invoiceId]?.reasonForRejection ||
    data['s107-reason-for-rejecting-contestation'] ||
    '';

  // Ensure invoice details exist
  data.s107InvoiceDetails = data.s107InvoiceDetails || {};
  data.s107InvoiceDetails[invoiceId] =
    data.s107InvoiceDetails[invoiceId] || {};

  // Save rejection details
  data.s107InvoiceDetails[invoiceId] = {
    ...data.s107InvoiceDetails[invoiceId],
    contestedMonths: 2,
    decision: 'Rejected',
    remainingMonths: 7,
    reasonForRejection: rejectionReason
  };

  // Update invoice status
  data.s107InvoiceStatuses = data.s107InvoiceStatuses || {};
  data.s107InvoiceStatuses[invoiceId] = 'Rejected';

  // Return to S107 invoice list
  res.redirect(
    '/version-48/uk-claims/resubmissions/invoices-in-s107-contestation'
  );

});
module.exports = router;