// External dependencies
const express = require('express');
const router = express.Router();
const bodyParser = require('body-parser');

router.use(bodyParser.json()); // to support JSON bodies
router.use(bodyParser.urlencoded({ extended: true })); // to support URL-encoded bodies


// Acutal Costs //

// Set treatment month values per person (used for claim-summary totals)
const treatmentMonths = {
  'Jane': 300.00
};

// Helper to check if all Treatments have a status set
function allTreatmentsHaveStatus(statuses, expectedCount) {
  return Object.keys(statuses).length === expectedCount &&
         Object.values(statuses).every(status => status !== '');
}


router.get([/resubmission-summary/], function(req, res) {
  const data = req.session.data;

  // === Status calculation logic
  const statuses = data.TreatmentStatuses || {};
  const treatmentList = ['Jane'];

  const allReviewed = Object.keys(statuses).length === treatmentList.length &&
                      Object.values(statuses).every(status => status !== '');

  const statusPriority = [
    'treatments-added-to-resub',
    'ready-to-send-for-peer-review',
    'peer-review-requested',
    'assigned-for-review',
    'peer-reviewed',
    'resubmission-sent-to-dh',
    'resubmission-completed'
  ];

  let currentStatus = data.resubStatus || '';
  let currentIndex = statusPriority.indexOf(currentStatus);

  if (!currentStatus || currentStatus === 'treatments-added-to-resub') {
    currentStatus = allReviewed ? 'ready-to-send-for-peer-review' : 'treatments-added-to-resub';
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
    const reviewedIndex = statusPriority.indexOf('ready-to-send-for-peer-review');
    if (reviewedIndex > currentIndex) {
      currentStatus = 'ready-to-send-for-peer-review';
    }
  }

  data.resubStatus = currentStatus;

  // === Summary value calculation logic
  const treatmentMonthSplits = data.treatmentMonthSplits || {};
  let maintainedTreatments = 0;
  let withdrawnTreatments = 0;
  let maintainedMonths = 0;
  let withdrawnMonths = 0;

  for (const [treatment, split] of Object.entries(treatmentMonthSplits)) {
    const m = split.maintained || 0;
    const w = split.withdrawn || 0;

    maintainedMonths += m;
    withdrawnMonths += w;

    if (m > 0) maintainedTreatments += 1;
    if (w > 0) withdrawnTreatments += 1;
  }

  const showResubSummary = data.showResubSummary;

  res.render('version-48/uk-claims/actual-costs/resubmission-summary', {
    data,
    showResubSummary,
    maintainedTreatments,
    withdrawnTreatments
  });
});


// View the claim summary
router.get([/claim-summary/], function(req, res) {

  const data = req.session.data;

  // Calculate the remaining claim cost
  const remainingClaimCost = calculateRemainingClaimCost(data);

  // Calculate the current credit note figures
  const creditedTreatmentSummary = calculateCreditedTreatmentSummary(data);

  res.render('version-48/uk-claims/actual-costs/claim-summary', {
    data: data,
    remainingClaimCost: remainingClaimCost,
    totalTreatmentCount: creditedTreatmentSummary.creditedTreatmentCount,
    totalAddedAmount: creditedTreatmentSummary.totalCreditNoteCost
  });

});


// Save details on claim summary and pass through to Claim history //
// Enter details of the claim
router.post([/claim-summary/], function(req, res) {
  // Date claim sent to MS
  const dateClaimSentDay = req.body['date-claim-sent-day'];
  const dateClaimSentMonth = req.body['date-claim-sent-month'];
  const dateClaimSentYear = req.body['date-claim-sent-year'];
  const dateClaimSent = dateClaimSentDay && dateClaimSentMonth && dateClaimSentYear
    ? `${dateClaimSentDay}/${dateClaimSentMonth}/${dateClaimSentYear}`
    : '07/04/2026';
  req.session.data['date-claim-sent'] = dateClaimSent;
  // Set flag that the date claim sent to the MS was provided in order to display the Resubmissions tab
  req.session.data['date-claim-sent-to-ms-provided'] = 'Yes'

  // Date Member State received the claim
  const dateDocsReceivedByMSDay = req.body['date-claim-documents-received-by-ms-day'];
  const dateDocsReceivedByMSMonth = req.body['date-claim-documents-received-by-ms-month'];
  const dateDocsReceivedByMSYear = req.body['date-claim-documents-received-by-ms-year'];
  const dateClaimDocumentsReceivedByMS = dateDocsReceivedByMSDay && dateDocsReceivedByMSMonth && dateDocsReceivedByMSYear
    ? `${dateDocsReceivedByMSDay}/${dateDocsReceivedByMSMonth}/${dateDocsReceivedByMSYear}`
    : '18/04/2026';
  req.session.data['date-claim-documents-received-by-ms'] = dateClaimDocumentsReceivedByMS;

  // Date S080 uploaded to DH eXchange
  const dateS080GlobalNoteUploadedDay = req.body['date-s080-global-note-uploaded-day'];
  const dateS080GlobalNoteUploadedMonth = req.body['date-s080-global-note-uploaded-month'];
  const dateS080GlobalNoteUploadedYear = req.body['date-s080-global-note-uploaded-year'];
  const dateS080GlobalNoteUploaded = dateS080GlobalNoteUploadedDay && dateS080GlobalNoteUploadedMonth && dateS080GlobalNoteUploadedYear
    ? `${dateS080GlobalNoteUploadedDay}/${dateS080GlobalNoteUploadedMonth}/${dateS080GlobalNoteUploadedYear}`
    : '07/04/2026';
  req.session.data['date-s080-global-note-uploaded'] = dateS080GlobalNoteUploaded;

  // Date claim documents delivered to the MS
  const dateClaimDocumentsDeliveredToMSDay = req.body['date-claim-documents-delivered-to-ms-day'];
  const dateClaimDocumentsDeliveredToMSMonth = req.body['date-claim-documents-delivered-to-ms-month'];
  const dateClaimDocumentsDeliveredToMSYear = req.body['date-claim-documents-delivered-to-ms-year'];
  const dateClaimDocumentsDeliveredToMS = dateClaimDocumentsDeliveredToMSDay && dateClaimDocumentsDeliveredToMSMonth && dateClaimDocumentsDeliveredToMSYear
    ? `${dateClaimDocumentsDeliveredToMSDay}/${dateClaimDocumentsDeliveredToMSMonth}/${dateClaimDocumentsDeliveredToMSYear}`
    : '07/04/2026';
  req.session.data['date-claim-documents-delivered-to-ms'] = dateClaimDocumentsDeliveredToMS;

    // Date claim documents acknowledged by the MS
    const dateClaimDocumentsAcknowledgedByMSDay = req.body['date-claim-documents-acknowledged-by-ms-day'];
    const dateClaimDocumentsAcknowledgedByMSMonth = req.body['date-claim-documents-acknowledged-by-ms-month'];
    const dateClaimDocumentsAcknowledgedByMSYear = req.body['date-claim-documents-acknowledged-by-ms-year'];
    const dateClaimDocumentsAcknowledgedByMS = dateClaimDocumentsAcknowledgedByMSDay && dateClaimDocumentsAcknowledgedByMSMonth && dateClaimDocumentsAcknowledgedByMSYear
      ? `${dateClaimDocumentsAcknowledgedByMSDay}/${dateClaimDocumentsAcknowledgedByMSMonth}/${dateClaimDocumentsAcknowledgedByMSYear}`
      : '18/04/2026';
    req.session.data['date-claim-documents-acknowledged-by-ms'] = dateClaimDocumentsAcknowledgedByMS;

  // Store other form fields
  req.session.data['claim-sent-to-ms-by'] = req.body['claim-sent-to-ms-by'];
  req.session.data['s080-uploaded-by'] = req.body['s080-uploaded-by'];
  req.session.data['claim-sent-by'] = req.body['claim-sent-by'];
  req.session.data['local-rina-id'] = req.body['local-rina-id'];
  req.session.data['international-rina-id'] = req.body['international-rina-id'];

  // Conditional flag to track claim summary details updated
  req.session.data['claim-summary-details-updated'] = 'yes';

  // Conditional flag to track if the date the claim documents were delivered to the MS has been updated
  req.session.data['date-claim-documents-delivered-to-ms-updated'] = 'yes';

  // Conditional flag to track if the date the claim documents were acknowledged by the MS has been updated
  req.session.data['date-claim-documents-acknowledged-by-ms-updated'] = 'yes';


  // Push data through to Claim history screen
  res.redirect('/version-48/uk-claims/actual-costs/claim-history');
});

// Pull through the input data onto the Claim history screen
router.get([/claim-history/], function(req, res) {
  res.render('version-48/uk-claims/actual-costs/claim-history', {
    data: req.session.data
  });
});


// Resubmissions //

// Create new resubmission (import S082 XML)
router.post([/enter-date-s082-received/], function(req, res) {

  const data = req.session.data;

  // Date S082 received
  const day = req.body['date-s082-received-day'];
  const month = req.body['date-s082-received-month'];
  const year = req.body['date-s082-received-year'];

  // Save date in DD/MM/YYYY format
  if (day && month && year) {
    data['date-s082-received'] = `${day}/${month}/${year}`;
  } else {
    data['date-s082-received'] = '10/12/2026';
  }

  // Redirect to upload S082 XML
  res.redirect('/version-48/uk-claims/actual-costs/upload-s082');

});


// Upload the S082 XML file
router.post([/upload-s082/], function(req, res) {

  // Redirect to check the uploaded file is correct
  res.redirect('/version-48/uk-claims/actual-costs/check-s082-upload');
});

// Check the uploaded file is correct
router.post([/check-s082-upload/], function(req, res) {

  // Redirect to Uploading screen
  res.redirect('/version-48/uk-claims/actual-costs/pause-uploading-s082-treatments');
});

// Uploading contested treatments from the S082 XML file
router.post([/pause-uploading-s082-treatments/], function(req, res) {

  // Redirect to Uploading screen
  res.redirect('/version-48/uk-claims/actual-costs/confirm-s082-contested-treatments');
});

// Check the contested treatments match those in RINA
router.post([/confirm-s082-contested-treatments/], function(req, res) {

  // Redirect to Confirmation resubmission created screen
  res.redirect('/version-48/uk-claims/actual-costs/cya-s082-contested-treatments');
});

// Check the contested treatments match those in RINA
router.post([/cya-s082-contested-treatments/], function(req, res) {

  // Conditional flag to track resubmission
  req.session.data['create-new-resub'] = 'yes';
  req.session.data.resubStatus = 'treatments-added-to-resub';

  // Redirect to Confirmation resubmission created screen
  res.redirect('/version-48/uk-claims/actual-costs/confirmation-actual-cost-resubmission-created');
});

// Create new resubmission
router.post([/create-new-actual-cost-resubmission/], function(req, res) {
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

  // Store other form fields
  req.session.data['number-of-contested-treatments'] = req.body['number-of-contested-treatments'];
  req.session.data['value-contested'] = req.body['value-contested'];
  req.session.data['member-state-reference'] = req.body['member-state-reference'];

  // Conditional flag to track resubmission
  req.session.data['create-new-resub'] = 'yes';

  // Redirect to next screen
  res.redirect('/version-48/uk-claims/actual-costs/confirmation-actual-cost-resubmission-created');
});


// Confirmation Actual Costs resubmission created
router.post([/confirmation-actual-cost-resubmission-created/], function(req, res) {

  // Redirect to the pending resubmissions screen
  res.redirect('/version-48/uk-claims/actual-costs/resubmissions');
});


// Handle treatment selection on the add-treatments-to-resubmission screen
router.post([/add-treatments-to-resubmission/], function(req, res) {
  const selectedTreatments = req.body.selectedTreatments || []; // array of treatment IDs

  // Save selected treatment IDs to session
  req.session.data.selectedTreatments = selectedTreatments;

  // Redirect to the confirmation/check screen
  res.redirect('/version-48/uk-claims/actual-costs/check-treatment-added-to-resubmission');
});


router.post([/check-treatments-added-to-resubmission/], function(req, res) {
  const selectedTreatments = req.body.selectedTreatments || []; // this is an array of selected IDs

  // Save them into the session
  req.session.data.selectedTreatments = selectedTreatments;

  // Optional: Set other status flags
  req.session.data['add-treatments-to-resub'] = 'yes';
  req.session.data.resubStatus = 'treatments-added-to-resub';
  req.session.data.showResubSummary = true;

  // Redirect to confirmation screen or back to resubmission overview
  res.redirect('/version-48/uk-claims/actual-costs/resubmissions');
});


router.get([/resubmissions/], function(req, res) {
  const data = req.session.data;

  if (req.query['create-new-resub']) {
    data['create-new-resub'] = req.query['create-new-resub'];
  }

  const existingStatus = data.resubStatus || '';

  const statusPriority = [
    'treatments-added-to-resub',
    'ready-to-send-for-peer-review',
    'peer-review-requested',
    'assigned-for-review',
    'peer-reviewed',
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

  // --- Treatment review checks ---
  const statuses = data.treatmentStatuses || {};
  const treatmentList = ['Jane'];

  const allReviewed = Object.keys(statuses).length === treatmentList.length &&
                      Object.values(statuses).every(status => status !== '');

  if (allReviewed) {
    if (statusPriority.indexOf('ready-to-send-for-peer-review') > statusPriority.indexOf(desiredStatus)) {
      desiredStatus = 'ready-to-send-for-peer-review';
    }
  }

  // --- Final save ---
  data.resubStatus = desiredStatus;

  res.render('version-48/uk-claims/actual-costs/resubmissions', {
    data
  });
});

router.post([/resubmission-summary/], function (req, res) {
  const data = req.session.data;

  data['resub-summary-details-updated'] = 'yes';

  const existingStatus = data.resubStatus || '';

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
    'treatments-added-to-resub',
    'ready-to-send-for-peer-review',
    'peer-review-requested',
    'assigned-for-review',
    'peer-reviewed',
    'resubmission-sent-to-dh',
    'resubmission-completed'
  ];

  const reviewStatuses = [
    'ready-to-send-for-peer-review',
    'peer-review-requested',
    'assigned-for-review',
    'peer-reviewed'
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

  // === Recheck treatment reviews and auto-upgrade ===
  const statuses = data.treatmentStatuses || {};
  const treatmentList = ['Jane'];

  const allReviewed = Object.keys(statuses).length === treatmentList.length &&
                      Object.values(statuses).every(status => status !== '');

  if (allReviewed) {
    const reviewIndex = statusPriority.indexOf('ready-to-send-for-peer-review');
    const currentStatusIndex = statusPriority.indexOf(data.resubStatus);

    if (reviewIndex > currentStatusIndex) {
      data.resubStatus = 'ready-to-send-for-peer-review';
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

  res.redirect('/version-48/uk-claims/actual-costs/resubmission-summary');
});

// Upload treatment evidence 

// Choose a file to upload
router.post([/treatment-upload-evidence/], function(req, res) {

  const uploadAdditionalEvidence = req.session.data['upload-additional-evidence']

  if (uploadAdditionalEvidence === 'yes'){
    res.redirect('/version-48/uk-claims/actual-costs/treatment-upload-additional-evidence?more-evidence=yes')
  } else {
    res.redirect('/version-48/uk-claims/actual-costs/treatment-upload-additional-evidence')
  }

})

// Do you want to upload additional evidence?
router.post([/treatment-upload-additional-evidence/], function(req, res) {
  
  const uploadAdditionalEvidence = req.session.data['upload-additional-evidence']

  if (uploadAdditionalEvidence === 'yes'){
    res.redirect('/version-48/uk-claims/actual-costs/treatment-upload-evidence?upload-additional-evidence=yes')
  } else {
    res.redirect('/version-48/uk-claims/actual-costs/check-uploaded-treatment-evidence')
  }

})

// Check the chosen evidence to upload
router.post([/check-uploaded-treatment-evidence/], function(req, res) {

  // Conditional flag to track if evidence has been uploaded
  req.session.data['upload-new-evidence'] = 'yes';

  // Redirect to the resubmission page
  res.redirect('/version-48/uk-claims/actual-costs/treatment-evidence');
});


// Maintain journey //
// Select the reasons to  maintain the treatment cost
router.post([/reasons-to-maintain-treatment-cost/], function(req, res) {

  let maintainReasons = req.body['reasons-to-maintain-treatment-cost'] || [];

  // Ensure it's always an array
  if (!Array.isArray(maintainReasons)) {
    maintainReasons = [maintainReasons];
  }

  // Remove unwanted values like "_unchecked"
  maintainReasons = maintainReasons.filter(r => r && r !== '_unchecked');

  // Save cleaned data
  req.session.data['reasons-to-maintain-treatment-cost'] = maintainReasons;

  res.redirect('/version-48/uk-claims/actual-costs/cya-maintain-treatment-cost');
});


// Pull through the input data onto the cya screen
router.get([/cya-maintain-treatment-cost/], function(req, res) {
  res.render('version-48/uk-claims/actual-costs/cya-maintain-treatment-cost', {
    data: req.session.data
  });
});

// Redirect cya to treatments within the resubmission screen
router.post([/cya-maintain-treatment-cost/], function(req, res) {
  const treatment = req.session.data.treatment;

  // Original cost per treatment
  const treatmentCosts = {
    'Jane': 300.00
  };

  if (treatment) {
    req.session.data.treatmentStatuses = req.session.data.treatmentStatuses || {};
    req.session.data.treatmentStatuses[treatment] = 'Maintained';

    // Update treatmentCostSplits
    req.session.data.treatmentCostSplits = req.session.data.treatmentCostSplits || {};
    req.session.data.treatmentCostSplits[treatment] = {
      maintained: treatmentCosts[treatment] || 0,
      withdrawn: 0
    };
  }

  res.redirect('/version-48/uk-claims/actual-costs/treatments-within-resubmission');
});


// Withdraw journey //
// Who made the request to withdraw?
router.post([/source-of-treatment-withdrawal/], function(req, res) {

  // Store the source of the withdrawal request
  const sourceOfTreatmentWithdrawal = req.body['treatment-withdrawal-source'];
  req.session.data['treatment-withdrawal-source'] = sourceOfTreatmentWithdrawal;

  // Redirect to select the reasons for withdrawing treatment cost claimed
  res.redirect('/version-48/uk-claims/actual-costs/reasons-to-withdraw-treatment-cost');
});

// Select the reasons to withdraw the treatment cost
router.post([/reasons-to-withdraw-treatment-cost/], function(req, res) {

  let withdrawReasons = req.body['reasons-to-withdraw-treatment-cost'] || [];

  // Ensure it's always an array
  if (!Array.isArray(withdrawReasons)) {
    withdrawReasons = [withdrawReasons];
  }

  // Remove unwanted values like "_unchecked"
  withdrawReasons = withdrawReasons.filter(r => r && r !== '_unchecked');

  // Save cleaned data
  req.session.data['reasons-to-withdraw-treatment-cost'] = withdrawReasons;


  // Redirect to add additional comments (optional)
  res.redirect('/version-48/uk-claims/actual-costs/cya-withdraw-treatment-cost');
});


router.post([/cya-withdraw-treatment-cost/], function(req, res) {
  const treatment = req.session.data.treatment; // e.g. 'Jane'
  const treatmentMonths = {
    'Jane': 300.00
  };

  // Set treatment status
  req.session.data.treatmentStatuses = req.session.data.treatmentStatuses || {};
  if (treatment) {
    req.session.data.treatmentStatuses[treatment] = 'Withdrawn';
  }

  // Set or update treatmentMonthSplits
  req.session.data.treatmentMonthSplits = req.session.data.treatmentMonthSplits || {};

  req.session.data.treatmentMonthSplits[treatment] = {
    maintained: 0,
    withdrawn: treatmentMonths[treatment] || 0
  };

  res.redirect('/version-48/uk-claims/actual-costs/treatments-within-resubmission');
});



// Partially maintain and partially withdraw journey //
// Enter the new accounting period
router.post([/enter-maintained-treatment-dates/], function(req, res) {

  // Start date of first maintained month date
  const startDateMaintainedTreatmentDay = req.body['start-date-maintained-treatment-day'];
  const startDateMaintainedTreatmentMonth = req.body['start-date-maintained-treatment-month'];
  const startDateMaintainedTreatmentYear = req.body['start-date-maintained-treatment-year'];
  const startDateMaintainedTreatment = startDateMaintainedTreatmentDay && startDateMaintainedTreatmentMonth && startDateMaintainedTreatmentYear
    ? `${startDateMaintainedTreatmentDay}/${startDateMaintainedTreatmentMonth}/${startDateMaintainedTreatmentYear}`
    : '01/02/2023';
  req.session.data['start-date-maintained-treatment'] = startDateMaintainedTreatment;

  // End date of last maintained month date
  const endDateMaintainedTreatmentDay = req.body['end-date-maintained-treatment-day'];
  const endDateMaintainedTreatmentMonth = req.body['end-date-maintained-treatment-month'];
  const endDateMaintainedTreatmentYear = req.body['end-date-maintained-treatment-year'];
  const endDateMaintainedTreatment = endDateMaintainedTreatmentDay && endDateMaintainedTreatmentMonth && endDateMaintainedTreatmentYear
    ? `${endDateMaintainedTreatmentDay}/${endDateMaintainedTreatmentMonth}/${endDateMaintainedTreatmentYear}`
    : '01/02/2023';
  req.session.data['end-date-maintained-treatment'] = endDateMaintainedTreatment;

  // Redirect to the confirm partial
  res.redirect('/version-48/uk-claims/actual-costs/confirm-maintained-and-withdrawn-costs');
});

// Confirm maintained and withdrawn treatment costs
router.post([/confirm-maintained-and-withdrawn-costs/], function(req, res) {

  // Maintained cost
  const partialMaintainedTreatmentCost = req.body['partial-maintained-treatment-cost'];
  req.session.data['partial-maintained-treatment-cost'] = partialMaintainedTreatmentCost;

  // Withdrawn cost
  const partialWithdrawnTreatmentCost = req.body['partial-withdrawn-treatment-cost'];
  req.session.data['partial-withdrawn-treatment-cost'] = partialWithdrawnTreatmentCost;

  // Redirect to the confirm partial
  res.redirect('/version-48/uk-claims/actual-costs/reasons-to-partially-maintain-treatment-cost');
});

// Select the reasons to partially maintain the treatment cost
router.post([/reasons-to-partially-maintain-treatment-cost/], function(req, res) {

  let partialMaintainReasons = req.body['reasons-to-partially-maintain-treatment-cost'] || [];

  // Ensure it's always an array
  if (!Array.isArray(partialMaintainReasons)) {
    partialMaintainReasons = [partialMaintainReasons];
  }

  // Remove unwanted values like "_unchecked"
  partialMaintainReasons = partialMaintainReasons.filter(r => r && r !== '_unchecked');

  // Save cleaned data
  req.session.data['reasons-to-partially-maintain-treatment-cost'] = partialMaintainReasons;


  // Redirect to add additional comments (optional)
  res.redirect('/version-48/uk-claims/actual-costs/source-of-partial-treatment-withdrawal');
});

// Who made the request to withdraw?
router.post([/source-of-partial-treatment-withdrawal/], function(req, res) {

  // Store the source of the partial withdrawal request
  const sourceOfPartialTreatmentWithdrawal = req.body['treatment-partial-withdrawal-source'];
  req.session.data['treatment-partial-withdrawal-source'] = sourceOfPartialTreatmentWithdrawal;

  // Redirect to select the reasons for withdrawing treatment cost claimed
  res.redirect('/version-48/uk-claims/actual-costs/reasons-to-partially-withdraw-treatment-cost');
});

// Select the reasons to withdraw the treatment cost
router.post([/reasons-to-partially-withdraw-treatment-cost/], function(req, res) {

  let partialWithdrawReasons = req.body['reasons-to-partially-withdraw-treatment-cost'] || [];

  // Ensure it's always an array
  if (!Array.isArray(partialWithdrawReasons )) {
    partialWithdrawReasons  = [partialWithdrawReasons ];
  }

  // Remove unwanted values like "_unchecked"
  partialWithdrawReasons  = partialWithdrawReasons .filter(r => r && r !== '_unchecked');

  // Save cleaned data
  req.session.data['reasons-to-partially-withdraw-treatment-cost'] = partialWithdrawReasons ;


  // Redirect to cya
  res.redirect('/version-48/uk-claims/actual-costs/cya-partially-maintain-and-withdraw-treatment-cost');
});

router.post([/cya-partially-maintain-and-withdraw-treatment-cost/], function(req, res) {
  const treatment = req.session.data.treatment; // e.g. 'Jane'
  const treatmentMonths = {
    'Jane': 300.00
  };

  // Set treatment status
  req.session.data.treatmentStatuses = req.session.data.treatmentStatuses || {};
  if (treatment) {
    req.session.data.treatmentStatuses[treatment] = 'Partial';
  }

  // Set or update treatmentMonthSplits
  req.session.data.treatmentMonthSplits = req.session.data.treatmentMonthSplits || {};

  req.session.data.treatmentMonthSplits[treatment] = {
    maintained: 0,
    withdrawn: treatmentMonths[treatment] || 0
  };

  res.redirect('/version-48/uk-claims/actual-costs/treatments-within-resubmission');
});

router.get([/treatments-within-resubmission/], function (req, res) {
  const data = req.session.data;
  const statuses = data.treatmentStatuses || {};
  const treatmentList = ['Jane'];

  const allReviewed = Object.keys(statuses).length === treatmentList.length &&
                      Object.values(statuses).every(status => status !== '');

  const currentStatus = data.resubStatus;

  // Update to 'ready-to-send-for-peer-review' if everything reviewed and we're still in early status
  if (allReviewed && (!currentStatus || currentStatus === 'treatments-added-to-resub')) {
    data.resubStatus = 'ready-to-send-for-peer-review';
  }

  // Handle transitions
  if (req.query['send-for-peer-review'] === 'yes') {
    data.resubStatus = 'peer-review-requested';
  }

  if (req.query['assign-to-me'] === 'yes') {
    data.resubStatus = 'assigned-for-review';
  }

  if (req.query['set-as-peer-reviewed'] === 'yes') {
    data.resubStatus = 'peer-reviewed';
  }

  res.render('version-48/uk-claims/actual-costs/treatments-within-resubmission', {
    data
  });
});

router.get([/treatment-details/], function(req, res) {
  res.render('version-48/uk-claims/actual-costs/treatment-details', {
    data: req.session.data
  });
});

router.post('/treatment-reasons-for-contestation', function(req, res) {

  let contestationReasons = req.body['reasons-for-contestation'] || [];

  // Convert to array if only one checkbox is selected
  if (!Array.isArray(contestationReasons)) {
    contestationReasons = [contestationReasons];
  }

  // Remove unchecked values
  contestationReasons = contestationReasons.filter(reason => reason !== '_unchecked');

  // Capture the free-text "Other" reason
  const otherContestationReason = req.body['other-contestation-reason'] || '';

  // Make sure contestation_reasons exists
  req.session.data.contestation_reasons =
    req.session.data.contestation_reasons || {};

  // Store the selected reasons against the treatment
  const treatment = req.session.data.treatment || 'Jane';

  req.session.data.contestation_reasons[treatment] = {
    reasons: contestationReasons,
    otherContestationReason: otherContestationReason
  };

  const reasonsRequiringAdditionalDetails = [
    'A duplicate or double treatment has been claimed',
    'The claimant is insured for their healthcare in the UK by another means. For example at the time of treatment they had an S1 or they were ordinarily resident in the UK',
    'The entitlement document is not valid or only covers part of the treatment period'
  ];

  const requiresAdditionalDetails = contestationReasons.some(reason =>
    reasonsRequiringAdditionalDetails.includes(reason)
  );

  if (requiresAdditionalDetails) {

    req.session.data['additional-details-required'] = 'yes';

    res.redirect('/version-48/uk-claims/actual-costs/enter-additional-details-from-ms');

  } else {

    req.session.data['additional-details-required'] = 'no';

    res.redirect('/version-48/uk-claims/actual-costs/treatment-reasons-for-contestation');

  }

});

router.post('/enter-additional-details-from-ms', function(req, res) {
  // Store the EHIC start date
  const ehicStartDateDay = req.body['ehic-start-date-day'];
  const ehicStartDateMonth = req.body['ehic-start-date-month'];
  const ehicStartDateYear = req.body['ehic-start-date-year'];
  const ehicStartDate = ehicStartDateDay && ehicStartDateMonth && ehicStartDateYear
    ? `${ehicStartDateDay}/${ehicStartDateMonth}/${ehicStartDateYear}`
    : undefined;
  req.session.data['ehic-start-date'] = ehicStartDate;
  

  // Store the EHIC end date
  const ehicEndDateDay = req.body['ehic-end-date-day'];
  const ehicEndDateMonth = req.body['ehic-end-date-month'];
  const ehicEndDateYear = req.body['ehic-end-date-year'];
  const ehicEndDate = ehicEndDateDay && ehicEndDateMonth && ehicEndDateYear
    ? `${ehicEndDateDay}/${ehicEndDateMonth}/${ehicEndDateYear}`
    : undefined;
  req.session.data['ehic-end-date'] = ehicEndDate;

  // Store the Member state reference letter ID
  req.session.data['ms-reference-letter-id'] = req.body['ms-reference-letter-id'];

  // Store the date on the Member state reference letter
  const dateOnMSReferenceLetterDay = req.body['date-on-ms-reference-letter-day'];
  const dateOnMSReferenceLetterMonth = req.body['date-on-ms-reference-letter-month'];
  const dateOnMSReferenceLetterYear = req.body['date-on-ms-reference-letter-year'];
  const dateOnMSReferenceLetter = dateOnMSReferenceLetterDay && dateOnMSReferenceLetterMonth && dateOnMSReferenceLetterYear
    ? `${dateOnMSReferenceLetterDay}/${dateOnMSReferenceLetterMonth}/${dateOnMSReferenceLetterYear}`
    : undefined;
  req.session.data['date-on-ms-reference-letter'] = dateOnMSReferenceLetter;

  // Store the duplicate treatment ID 1
  req.session.data['duplicate-treatment-id-1'] = req.body['duplicate-treatment-id-1'];

  // Store the duplicate treatment ID 2
  req.session.data['duplicate-treatment-id-2'] = req.body['duplicate-treatment-id-2'];

  // Store the start date of the UK issued S1
  const startDateOfUKIssuedS1Day = req.body['start-date-of-uk-issued-s1-day'];
  const startDateOfUKIssuedS1Month = req.body['start-date-of-uk-issued-s1-month'];
  const startDateOfUKIssuedS1Year = req.body['start-date-of-uk-issued-s1-year'];
  const startDateOfUKIssuedS1 = startDateOfUKIssuedS1Day && startDateOfUKIssuedS1Month && startDateOfUKIssuedS1Year
    ? `${startDateOfUKIssuedS1Day}/${startDateOfUKIssuedS1Month}/${startDateOfUKIssuedS1Year}`
    : undefined;
  req.session.data['start-date-of-uk-issued-s1'] = startDateOfUKIssuedS1;

  // Store the end date of the UK issued S1
  const endDateOfUKIssuedS1Day = req.body['end-date-of-uk-issued-s1-day'];
  const endDateOfUKIssuedS1Month = req.body['end-date-of-uk-issued-s1-month'];
  const endDateOfUKIssuedS1Year = req.body['end-date-of-uk-issued-s1-year'];
  const endDateOfUKIssuedS1 = endDateOfUKIssuedS1Day && endDateOfUKIssuedS1Month && endDateOfUKIssuedS1Year
    ? `${endDateOfUKIssuedS1Day}/${endDateOfUKIssuedS1Month}/${endDateOfUKIssuedS1Year}`
    : undefined;
  req.session.data['end-date-of-uk-issued-s1'] = endDateOfUKIssuedS1;

  // Redirect to cya screen
  res.redirect('/version-48/uk-claims/actual-costs/cya-reason-for-contestation');
});

// Check the PRC details
router.post('/cya-reason-for-contestation', function(req, res) {

  // Clear flag if previously set
  req.session.data['additional-details-required'] = 'yes'

  // Redirect to the Request a PRC screen
  res.redirect('/version-48/uk-claims/actual-costs/treatment-reasons-for-contestation');
});


// OVM Contact
// What do you need to request from the Overseas Visitor Manager (OVM)?
router.post('/contact-ovm', function(req, res) {

  let contactOVMReasons = req.body['reasons-to-contact-ovm'] || [];

  // Ensure it's always an array
  if (!Array.isArray(contactOVMReasons)) {
    contactOVMReasons = [contactOVMReasons];
  }

  // Remove unwanted values such as "_unchecked"
  contactOVMReasons = contactOVMReasons.filter(function(reason) {
    return reason && reason !== '_unchecked';
  });

  // Capture the "Other" free-text comments
  const otherContactOVMReasonComments =
    (req.body['other-reason-to-contact-ovm-comments'] || '').trim();

  // If "Other" was selected and comments have been entered,
  // combine them into the same list item
  if (otherContactOVMReasonComments) {
    contactOVMReasons = contactOVMReasons.map(function(reason) {

      if (reason === 'Other') {
        return 'Other - ' + otherContactOVMReasonComments;
      }

      return reason;

    });
  }

  // Store the reasons in session
  req.session.data['reasons-to-contact-ovm'] = contactOVMReasons;

  // Also store the free-text separately
  req.session.data['other-reason-to-contact-ovm-comments'] =
    otherContactOVMReasonComments;

  // Mark the page as submitted
  req.session.data['reason-to-contact-ovm-submitted'] = 'Yes';

  req.session.data['follow-up-emails-triggered'] = 'Yes';

  res.redirect('/version-48/uk-claims/actual-costs/contact-ovm?treatment=Jane');

});

// Select the response received from the OVM
router.post('/ovm-response', function(req, res) {

  // Capture the Dynamics reference number in the session data
  const ovmResponseDynamicsReference = req.session.data['ovm-response-dynamics-ref'];

  // Store the Dynamics reference number in the session data
  req.session.data['ovm-response-dynamics-ref'] = ovmResponseDynamicsReference;

  // Capture the "Other" free-text response
  const otherOVMResponseComments = (req.body['other-ovm-response-comments'] || '').trim();

  // Capture the selected OVM responses
  let ovmResponse = req.body['ovm-response-received'] || [];

  if (!Array.isArray(ovmResponse)) {
    ovmResponse = [ovmResponse];
  }

  // Remove unwanted values such as "_unchecked"
  ovmResponse = ovmResponse.filter(function(response) {
    return response && response !== '_unchecked';
  });

  // If "Other" has been selected and free-text has been entered
  if (otherOVMResponseComments) {
    ovmResponse = ovmResponse.filter(function(response) {
      return response !== 'Other';
    });

    ovmResponse.push(otherOVMResponseComments);
  }

  // Store the responses in session data
  req.session.data['ovm-response-received'] = ovmResponse;

  // Store the free-text separately as well, in case it is needed elsewhere
  req.session.data['other-ovm-response-comments'] = otherOVMResponseComments;

  req.session.data['ovm-response-submitted'] = 'Yes';

  res.redirect('/version-48/uk-claims/actual-costs/request-additional-information-from-ovm');

});

// Do you want to request any additional information from the OVM?
router.post('/request-additional-information-from-ovm', function(req, res) {

  const requestAdditionalInformationFromOVM = req.session.data['request-additional-information-from-ovm']

  if (requestAdditionalInformationFromOVM === 'Yes'){
    res.redirect('/version-48/uk-claims/actual-costs/reason-for-additional-info-from-ovm')
  } else {
    res.redirect('/version-48/uk-claims/actual-costs/contact-ovm')
  }

})

// Check the PRC details
router.post('/reason-for-additional-info-from-ovm', function(req, res) {

  const reasonForContactingOVMAgain = req.session.data['request-additional-info-reasons-to-contact-ovm']

  req.session.data['more-details-required-from-ovm'] = 'Yes'

  // Redirect to the Request a PRC screen
  res.redirect('/version-48/uk-claims/actual-costs/contact-ovm');
});


// Request a PRC //
// PRC details
router.post('/request-prc', function(req, res) {
  // PRC start date
  const prcStartDateDay = req.body['start-date-prc-day'];
  const prcStartDateMonth = req.body['start-date-prc-month'];
  const prcStartDateYear = req.body['start-date-prc-year'];
  const prcStartDate = prcStartDateDay && prcStartDateMonth && prcStartDateYear
    ? `${prcStartDateDay}/${prcStartDateMonth}/${prcStartDateYear}`
    : '01/02/2023';
  req.session.data['start-date-prc'] = prcStartDate;

  // PRC end date
  const prcEndDateDay = req.body['end-date-prc-day'];
  const prcEndDateMonth = req.body['end-date-prc-month'];
  const prcEndDateYear = req.body['end-date-prc-year'];
  const prcEndDate = prcEndDateDay && prcEndDateMonth && prcEndDateYear
    ? `${prcEndDateDay}/${prcEndDateMonth}/${prcEndDateYear}`
    : '01/02/2023';
  req.session.data['end-date-prc'] = prcEndDate;

  // Store other form fields
  req.session.data['prc-requested-by'] = req.body['prc-requested-by'];
  req.session.data['number-of-attachments-requested'] = req.body['number-of-attachments-requested'];

  // Redirect to cya screen
  res.redirect('/version-48/uk-claims/actual-costs/cya-request-prc');
});

// Check the PRC details
router.post('/cya-request-prc', function(req, res) {

  // Conditional flag to track if PRC request details were submitted
  req.session.data['prc-request-details-submitted'] = 'yes';

  // Redirect to the Request a PRC screen
  res.redirect('/version-48/uk-claims/actual-costs/request-prc');
});

// Check the PRC details
router.post('/prc-not-received', function(req, res) {

  // Store reason why PRC not received
  req.session.data['reason-for-no-prc'] = req.body['reason-for-no-prc'];

  // Store RINA reference
  req.session.data['prc-response-not-received-rina-ref'] = req.body['prc-response-not-received-rina-ref'];

  // Conditional flag to track if PRC response recieved
  req.session.data['prc-not-received'] = 'yes';

  // Redirect to the Request a PRC screen
  res.redirect('/version-48/uk-claims/actual-costs/request-prc');
});

// Upload a copy of the PRC
router.post('/upload-prc', function(req, res) {

  // Conditional flag to track if PRC request details were submitted
  req.session.data['prc-uploaded'] = 'yes';

  // Redirect to the Request a PRC screen
  res.redirect('/version-48/uk-claims/actual-costs/request-prc');
});


// Add notes to OVM details //
// Add a new note
router.post('/ovm-details', function(req, res) {

  const ovmNote = req.body['ovm-note'];

  if (ovmNote) {

    const notes = req.session.data.notes || [];

    notes.push({
      type: 'manual',
      text: ovmNote
    });

    req.session.data.notes = notes;

    req.session.data['new-ovm-note'] = 'yes';
  }

  // Redirect to the OVM details with new note displayed
  res.redirect('/version-48/uk-claims/actual-costs/ovm-details');
});

// Add a new note
router.post('/enter-new-ovm-name', function(req, res) {

  // Capture the existing OVM details before updating them
  const previousOvmDetails = {
    name: req.session.data['previous-ovm-name'] || 'Hailey Smith',
    email: req.session.data['previous-ovm-email'] || 'hailey.smith@nhstrust.net',
    telephone: req.session.data['previous-ovm-telephone'] || '07123456789'
  };

  const notes = req.session.data.notes || [];

  notes.push({
    type: 'ovm-details-updated',
    text: `OVM details changed. Previous OVM details
  
  OVM name: ${previousOvmDetails.name}
  OVM email address: ${previousOvmDetails.email}
  Telephone number: ${previousOvmDetails.telephone}`
  });

  req.session.data.notes = notes;

  // Save the new OVM details
  req.session.data['ovm-name'] = req.body['ovm-name'];
  req.session.data['ovm-email'] = req.body['ovm-email'];
  req.session.data['ovm-telephone'] = req.body['ovm-telephone'];

  // Redirect to the OVM details with new note displayed
  res.redirect('/version-48/uk-claims/actual-costs/check-new-ovm-details');
});

// Add a new note
router.post('/check-new-ovm-details', function(req, res) {

  // Conditional flag to track if OVM details updated to an active OVM
  req.session.data['ovm-details-updated'] = 'Yes';

  // Redirect to the OVM details with new note displayed
  res.redirect('/version-48/uk-claims/actual-costs/ovm-details');
});

// Are you sure you want to cancel updating the OVM's details?
router.get('/cancel-updating-ovms-details', function (req, res) {
  req.session.data['return-url'] = req.query.from

  res.render('version-48/uk-claims/actual-costs/cancel-updating-ovms-details')
})

router.post('/cancel-updating-ovms-details', function (req, res) {
  const cancelUpdatingOVMSDetails =
    req.session.data['cancel-updating-ovms-details']

  if (cancelUpdatingOVMSDetails === 'Yes') {
    res.redirect('/version-48/uk-claims/actual-costs/ovm-details')
  } else {
    res.redirect(req.session.data['return-url'])
  }
})

////////////////////////////////

// Actual Cost Credit Notes //

//////////////////////////////

// Treatment records used by the Actual Cost Credit Note journey
const treatmentRecords = [
  {
    treatmentId: '559015570',
    invoiceId: '282839442',
    firstName: 'Charlie',
    lastName: 'Brooks',
    entitlement: 'EHIC',
    initialCost: 300.00
  },
  {
    treatmentId: '559015572',
    invoiceId: '228291723',
    firstName: 'Joel',
    lastName: 'Diaz',
    entitlement: 'EHIC',
    initialCost: 499.00
  },
  {
    treatmentId: '559015577',
    invoiceId: '219231700',
    firstName: 'Elijah',
    lastName: 'Hill',
    entitlement: 'EHIC',
    initialCost: 55.00
  }
];

// Treatment IDs used in credit note notifications
const creditNoteTreatmentIds = {
  Charlie: '559015570',
  Joel: '559015572',
  Elijah: '559015577'
};

// Calculate the number and original value of treatments added to the credit note
function calculateCreditNoteSummary(data) {
  const selectedTreatmentIds = data.selectedTreatments || [];

  const selectedTreatments = treatmentRecords.filter(treatment =>
    selectedTreatmentIds.includes(treatment.treatmentId)
  );

  const totalTreatmentCount = selectedTreatments.length;

  const totalAddedAmount = selectedTreatments.reduce((total, treatment) => {
    return total + Number(treatment.initialCost);
  }, 0);

  return {
    totalTreatmentCount,
    totalAddedAmount: totalAddedAmount.toFixed(2)
  };
}

// Calculate the number of treatments credited and the current total
// cost of all credit notes
function calculateCreditedTreatmentSummary(data) {

  const creditedAmounts = data.creditedAmounts || {};
  const treatmentStatuses = data.treatmentStatuses || {};
  const s087TreatmentStatuses = data.s087TreatmentStatuses || {};
  const contestedAmounts = data.contestedAmounts || {};
  const contestedTreatments = data.s087ContestedTreatments || [];

  // Check whether S085 has been sent to the Member State
  const s085SentToMS =
    Boolean(data['date-s085-sent-to-ms']) &&
    Boolean(data['s085-sent-to-ms-by']);

  // No credited treatments or credit-note cost should be displayed
  // until S085 has been sent
  if (!s085SentToMS) {
    return {
      creditedTreatmentCount: 0,
      totalCreditNoteCost: '0.00'
    };
  }

  // Convert amounts into pence to avoid floating-point rounding issues
  function toPence(amount) {
    const numericAmount = parseFloat(
      String(amount ?? '0').replace(/[£,]/g, '')
    );

    return Number.isFinite(numericAmount)
      ? Math.round(numericAmount * 100)
      : 0;
  }

  // Count treatments that have been credited
  const creditedTreatmentCount = Object.keys(creditedAmounts).filter(
    treatment => treatmentStatuses[treatment] === 'Credited'
  ).length;

  // Calculate the total amount credited
  const totalCreditedInPence = Object.entries(creditedAmounts).reduce(
    (total, [treatment, amount]) => {
      return treatmentStatuses[treatment] === 'Credited'
        ? total + toPence(amount)
        : total;
    },
    0
  );

  // Add back contested amounts where the Member State's
  // contestation has been accepted
  let totalAcceptedContestedInPence = 0;

  contestedTreatments.forEach(treatment => {
    if (s087TreatmentStatuses[treatment] === 'Accepted') {

      const creditedAmount = toPence(creditedAmounts[treatment]);

      const contestedAmount = toPence(
        contestedAmounts[treatment] ??
        (contestedTreatments.length === 1
          ? data['s087-value-contested']
          : 0)
      );

      // Do not add back more than was originally credited
      totalAcceptedContestedInPence += Math.min(
        contestedAmount,
        creditedAmount
      );
    }
  });

  const totalCreditNoteCostInPence =
    totalCreditedInPence - totalAcceptedContestedInPence;

  return {
    creditedTreatmentCount: creditedTreatmentCount,
    totalCreditNoteCost: (totalCreditNoteCostInPence / 100).toFixed(2)
  };
}

// Calculate the remaining cost of the claim
function calculateRemainingClaimCost(data) {

  // Original total value of the claim before any credit notes
  const originalClaimTotal = 3712.00;

  // Convert an amount into pence to avoid floating-point rounding issues
  function toPence(amount) {
    const numericAmount = parseFloat(
      String(amount || '0').replace(/[£,]/g, '')
    );

    return Number.isFinite(numericAmount)
      ? Math.round(numericAmount * 100)
      : 0;
  }

  // Check whether the S085 credit note has actually been sent
  const s085SentToMS =
    Boolean(data['date-s085-sent-to-ms']) &&
    Boolean(data['s085-sent-to-ms-by']);

  // Until S085 is sent, the original claim total remains unchanged
  if (!s085SentToMS) {
    return originalClaimTotal.toFixed(2);
  }

  // -----------------------------------------
  // Deduct the amounts credited in S085
  // -----------------------------------------

  const creditedAmounts = data.creditedAmounts || {};

  const totalCreditedInPence = Object.values(creditedAmounts).reduce(
    (total, amount) => total + toPence(amount),
    0
  );

  // -----------------------------------------
  // Add back amounts accepted following S087
  // -----------------------------------------

  const contestedTreatments = data.s087ContestedTreatments || [];
  const s087TreatmentStatuses = data.s087TreatmentStatuses || {};
  const contestedAmounts = data.contestedAmounts || {};

  let totalAcceptedContestedInPence = 0;

  contestedTreatments.forEach(treatment => {

    // Only add back a contested amount when the Claims Officer
    // has accepted the Member State's contestation
    if (s087TreatmentStatuses[treatment] === 'Accepted') {

      let contestedAmount = contestedAmounts[treatment];

      // Fallback for a single contested treatment if its amount
      // is stored in the overall S087 value field instead
      if (
        contestedAmount === undefined &&
        contestedTreatments.length === 1
      ) {
        contestedAmount = data['s087-value-contested'];
      }

      totalAcceptedContestedInPence += toPence(contestedAmount);
    }
  });

  // -----------------------------------------
  // Calculate the remaining claim cost
  // -----------------------------------------

  const remainingClaimCostInPence =
    toPence(originalClaimTotal) -
    totalCreditedInPence +
    totalAcceptedContestedInPence;

  return (remainingClaimCostInPence / 100).toFixed(2);
}

// Save a notification for an individual treatment status change
function setTreatmentStatusNotification(req, treatmentName, status) {

  const treatmentId = creditNoteTreatmentIds[treatmentName];

  req.session.data.treatmentStatuses =
    req.session.data.treatmentStatuses || {};

  req.session.data.treatmentStatuses[treatmentName] = status;

  req.session.data.creditNoteNotification = {
    status: status,
    message: `Treatment ${treatmentId} marked as ${status.toLowerCase()}`
  };
}

// Add treatments to credit note
router.post([/add-treatments-to-credit-note/], function (req, res) {
  const data = req.session.data;

  // Get selected treatment IDs and ensure they are stored as an array
  let selectedTreatments = req.body.selectedTreatments || [];

  if (!Array.isArray(selectedTreatments)) {
    selectedTreatments = [selectedTreatments];
  }

  // Only retain valid treatment IDs and remove duplicates
  selectedTreatments = [...new Set(selectedTreatments)].filter(id =>
    treatmentRecords.some(treatment => treatment.treatmentId === id)
  );

  // Save selected treatment IDs to session
  data.selectedTreatments = selectedTreatments;

  // Calculate the credit note summary immediately
  const summary = calculateCreditNoteSummary(data);

  data.totalTreatmentCount = summary.totalTreatmentCount;
  data.totalAddedAmount = summary.totalAddedAmount;

  // Redirect to the confirmation/check screen
  res.redirect('/version-48/uk-claims/actual-costs/check-treatments-added-to-credit-note');
});

// Check treatments added to credit note
router.post(['/check-treatments-added-to-credit-note/'], function(req, res) {

  const data = req.session.data;

  // Confirm credit note created with treatments added
  data['credit-note-created'] = 'yes';

  // Set the credit note's status
  data.creditNoteStatus = 'treatments-added-to-credit-note';

  // Set a one-time success notification
  data.creditNoteNotification = 'treatments-added-to-credit-note';

  res.redirect('/version-48/uk-claims/actual-costs/credit-notes');
});


// View credit notes and determine the credit note status
router.get([/credit-notes/], function(req, res) {
  const data = req.session.data;

  // -----------------------------------------
  // Treatments-added notifications
  // -----------------------------------------

  const showTreatmentsAddedNotification =
    data.creditNoteNotification === 'treatments-added-to-credit-note';

  const showRevisedS085Notification =
    data.creditNoteNotification === 'revised-s085-treatments-added';

  if (showTreatmentsAddedNotification || showRevisedS085Notification) {
    delete data.creditNoteNotification;
  }

  // -----------------------------------------
  // Create new credit note
  // -----------------------------------------

  if (req.query['create-new-credit-note']) {
    data['create-new-credit-note'] =
      req.query['create-new-credit-note'];
  }

  const creditNoteCreated =
    data['credit-note-created'] === 'yes';


  // -----------------------------------------
  // Determine credit note status
  // -----------------------------------------

  if (data.creditNoteStatus !== 'credit-note-completed') {

    // S088 sent to Member State
    // Both the sending date and sender's name must be entered
    if (
      data['date-s088-sent-to-ms'] &&
      data['s088-sent-to-ms-by']
    ) {
      data.creditNoteStatus = 's088-sent-to-ms';

    // S087 received, but S088 has not yet been sent
    } else if (data.creditNoteStatus === 's087-received') {

      data.creditNoteStatus = 's087-received';

    } else {

      // Check whether any treatments have been credited
      const treatmentStatuses = data.treatmentStatuses || {};

      const anyTreatmentCredited = Object.values(treatmentStatuses).some(
        status => status === 'Credited'
      );

      // S085 sent to Member State
      if (
        data['date-s085-sent-to-ms'] &&
        data['s085-sent-to-ms-by']
      ) {
        data.creditNoteStatus = 'credit-note-sent-to-ms';

      // S085 created but not yet sent
      } else if (data['s085-generated'] === 'Yes') {
        data.creditNoteStatus = 'credit-note-ready-to-send';

      // At least one treatment has been credited
      } else if (anyTreatmentCredited) {
        data.creditNoteStatus = 'credit-note-in-progress';

      // No treatments credited yet
      } else {
        data.creditNoteStatus = '';
      }
    }
  }


  // -----------------------------------------
  // Render credit notes screen
  // -----------------------------------------

  res.render('version-48/uk-claims/actual-costs/credit-notes', {
    data,
    creditNoteCreated,
    showTreatmentsAddedNotification,
    showRevisedS085Notification
  });

});

// View the treatment details
router.get(['/credit-note-treatment/'], function (req, res) {
  const data = req.session.data;

  // Identify the selected treatment
  const treatmentName =
    req.query['credit-note-treatment'] ||
    data['credit-note-treatment'] ||
    'Charlie';

  data['credit-note-treatment'] = treatmentName;

  // Retrieve the S087 contested treatments
  const contestedTreatments = data.s087ContestedTreatments || [];

  // Determine whether this treatment is being viewed as part of an S087 contestation
  if (req.query['treatment-contested'] === 'yes') {
    data['treatment-contested'] = 'yes';
  } else if (contestedTreatments.includes(treatmentName)) {
    data['treatment-contested'] = 'yes';
  } else {
    data['treatment-contested'] = 'no';
  }

  // Initialise treatment statuses
  data.treatmentStatuses = data.treatmentStatuses || {};
  data.s087TreatmentStatuses = data.s087TreatmentStatuses || {};

  res.render('version-48/uk-claims/actual-costs/credit-note-treatment', {
    data: data
  });
});

// Accept the Member State's contestation
router.post([/accept-s087-contestation/], function (req, res) {
  const data = req.session.data;
  const treatmentName = data['credit-note-treatment'] || 'Elijah';

  // Update the S087 contestation status only
  data.s087TreatmentStatuses = data.s087TreatmentStatuses || {};
  data.s087TreatmentStatuses[treatmentName] = 'Accepted';

  // Return to the treatments included in the S087
  res.redirect('/version-48/uk-claims/actual-costs/treatments-in-s087-contestation');
});

// Do you want to partially credit the treatment cost?
router.post([/partially-credit-treatment-cost/], function (req, res) {
  const data = req.session.data;
  const treatmentName = data['credit-note-treatment'];

  // Find the treatment being worked on
  const treatment = treatmentRecords.find(
    treatment => treatment.firstName === treatmentName
  );

  if (!treatment) {
    return res.status(404).send('Treatment record not found');
  }

  // Create or retrieve the individual treatment details
  data.creditedTreatmentDetails = data.creditedTreatmentDetails || {};
  data.creditedTreatmentDetails[treatmentName] =
    data.creditedTreatmentDetails[treatmentName] || {};

  const treatmentDetails = data.creditedTreatmentDetails[treatmentName];

  const answer = req.body['partially-credit-treatment-cost'];

  // Save the answer
  treatmentDetails['partially-credit-treatment-cost'] = answer;
  data['partially-credit-treatment-cost'] = answer;

  if (answer === 'Yes') {

    // Continue to the partial credit journey
    res.redirect('/version-48/uk-claims/actual-costs/credit-full-treatment-period');

  } else {

    // Automatically use the original cost of the selected treatment
    const fullTreatmentCost = Number(treatment.initialCost).toFixed(2);

    treatmentDetails['treatment-cost-to-credit'] = fullTreatmentCost;
    data['treatment-cost-to-credit'] = fullTreatmentCost;

    // Continue to the reason for crediting
    res.redirect('/version-48/uk-claims/actual-costs/reason-for-crediting-treatment');
  }
});


// Do you want to credit the treatment period in full?
router.post([/credit-full-treatment-period/], function (req, res) {
  const data = req.session.data;
  const treatmentName = data['credit-note-treatment'] || 'Charlie';

  data.creditedTreatmentDetails = data.creditedTreatmentDetails || {};
  data.creditedTreatmentDetails[treatmentName] =
    data.creditedTreatmentDetails[treatmentName] || {};

  const treatmentDetails = data.creditedTreatmentDetails[treatmentName];

  treatmentDetails['credit-full-treatment-period'] =
    req.body['credit-full-treatment-period'];

  data['credit-full-treatment-period'] =
    req.body['credit-full-treatment-period'];

  if (treatmentDetails['credit-full-treatment-period'] === 'Yes') {

    // Use the original treatment period when crediting the full period
    if (treatmentName === 'Charlie') {
      treatmentDetails['treatment-start-date-to-credit-day'] = '01';
      treatmentDetails['treatment-start-date-to-credit-month'] = '03';
      treatmentDetails['treatment-start-date-to-credit-year'] = '2025';
      treatmentDetails['treatment-end-date-to-credit-day'] = '05';
      treatmentDetails['treatment-end-date-to-credit-month'] = '03';
      treatmentDetails['treatment-end-date-to-credit-year'] = '2025';
    } else if (treatmentName === 'Joel') {
      treatmentDetails['treatment-start-date-to-credit-day'] = '01';
      treatmentDetails['treatment-start-date-to-credit-month'] = '03';
      treatmentDetails['treatment-start-date-to-credit-year'] = '2025';
      treatmentDetails['treatment-end-date-to-credit-day'] = '05';
      treatmentDetails['treatment-end-date-to-credit-month'] = '03';
      treatmentDetails['treatment-end-date-to-credit-year'] = '2025';
    } else {
      treatmentDetails['treatment-start-date-to-credit-day'] = '01';
      treatmentDetails['treatment-start-date-to-credit-month'] = '03';
      treatmentDetails['treatment-start-date-to-credit-year'] = '2025';
      treatmentDetails['treatment-end-date-to-credit-day'] = '05';
      treatmentDetails['treatment-end-date-to-credit-month'] = '03';
      treatmentDetails['treatment-end-date-to-credit-year'] = '2025';
    }

    res.redirect('/version-48/uk-claims/actual-costs/enter-treatment-cost-to-credit');

  } else {
    res.redirect('/version-48/uk-claims/actual-costs/enter-treatment-period-to-credit');
  }
});


// Enter the treatment period to credit
router.post([/enter-treatment-period-to-credit/], function (req, res) {
  const data = req.session.data;
  const treatmentName = data['credit-note-treatment'] || 'Charlie';

  data.creditedTreatmentDetails = data.creditedTreatmentDetails || {};
  data.creditedTreatmentDetails[treatmentName] =
    data.creditedTreatmentDetails[treatmentName] || {};

  const treatmentDetails = data.creditedTreatmentDetails[treatmentName];

  // Save the start date using the existing field names
  treatmentDetails['treatment-start-date-to-credit-day'] =
    req.body['treatment-start-date-to-credit-day'];

  treatmentDetails['treatment-start-date-to-credit-month'] =
    req.body['treatment-start-date-to-credit-month'];

  treatmentDetails['treatment-start-date-to-credit-year'] =
    req.body['treatment-start-date-to-credit-year'];

  // Save the end date using the existing field names
  treatmentDetails['treatment-end-date-to-credit-day'] =
    req.body['treatment-end-date-to-credit-day'];

  treatmentDetails['treatment-end-date-to-credit-month'] =
    req.body['treatment-end-date-to-credit-month'];

  treatmentDetails['treatment-end-date-to-credit-year'] =
    req.body['treatment-end-date-to-credit-year'];

  // Retain the existing session fields for compatibility
  data['treatment-start-date-to-credit-day'] =
    req.body['treatment-start-date-to-credit-day'];

  data['treatment-start-date-to-credit-month'] =
    req.body['treatment-start-date-to-credit-month'];

  data['treatment-start-date-to-credit-year'] =
    req.body['treatment-start-date-to-credit-year'];

  data['treatment-end-date-to-credit-day'] =
    req.body['treatment-end-date-to-credit-day'];

  data['treatment-end-date-to-credit-month'] =
    req.body['treatment-end-date-to-credit-month'];

  data['treatment-end-date-to-credit-year'] =
    req.body['treatment-end-date-to-credit-year'];

  res.redirect('/version-48/uk-claims/actual-costs/enter-treatment-cost-to-credit');
});


// Enter the treatment cost to credit
router.post([/enter-treatment-cost-to-credit/], function (req, res) {
  const data = req.session.data;
  const treatmentName = data['credit-note-treatment'] || 'Charlie';

  const rawCost = String(req.body['treatment-cost-to-credit'] || '')
    .replace(/[£,]/g, '');

  const numericCost = parseFloat(rawCost);

  const formattedCost = Number.isFinite(numericCost)
    ? numericCost.toFixed(2)
    : '0.00';

  data.creditedTreatmentDetails = data.creditedTreatmentDetails || {};
  data.creditedTreatmentDetails[treatmentName] =
    data.creditedTreatmentDetails[treatmentName] || {};

  data.creditedTreatmentDetails[treatmentName]['treatment-cost-to-credit'] =
    formattedCost;

  // Retain the original field name
  data['treatment-cost-to-credit'] = formattedCost;

  res.redirect('/version-48/uk-claims/actual-costs/reason-for-crediting-treatment');
});


// Enter the reason for crediting the treatment cost
router.post([/reason-for-crediting-treatment/], function (req, res) {
  const data = req.session.data;
  const treatmentName = data['credit-note-treatment'] || 'Charlie';

  data.creditedTreatmentDetails = data.creditedTreatmentDetails || {};
  data.creditedTreatmentDetails[treatmentName] =
    data.creditedTreatmentDetails[treatmentName] || {};

  data.creditedTreatmentDetails[treatmentName]['reason-for-crediting-treatment'] =
    req.body['reason-for-crediting-treatment'];

  // Retain the original field name
  data['reason-for-crediting-treatment'] =
    req.body['reason-for-crediting-treatment'];

  res.redirect('/version-48/uk-claims/actual-costs/cya-credit-treatment-cost');
});


// Pull through the input data onto the CYA screen
router.get([/cya-credit-treatment-cost/], function (req, res) {
  const data = req.session.data;
  const treatmentName = data['credit-note-treatment'] || 'Charlie';

  data.creditedTreatmentDetails = data.creditedTreatmentDetails || {};
  data.creditedTreatmentDetails[treatmentName] =
    data.creditedTreatmentDetails[treatmentName] || {};

  res.render('version-48/uk-claims/actual-costs/cya-credit-treatment-cost', {
    data: data
  });
});


// Check your answers before crediting the treatment cost
router.post([/cya-credit-treatment-cost/], function (req, res) {
  const data = req.session.data;
  const treatmentName = data['credit-note-treatment'] || 'Charlie';

  const treatmentDetails =
    data.creditedTreatmentDetails &&
    data.creditedTreatmentDetails[treatmentName];

  // Read the credited amount from the selected treatment
  const rawCost = String(
    treatmentDetails &&
    treatmentDetails['treatment-cost-to-credit'] || '0'
  ).replace(/[£,]/g, '');

  const creditedAmount = parseFloat(rawCost);

  data.treatmentStatuses = data.treatmentStatuses || {};
  data.creditedAmounts = data.creditedAmounts || {};

  // Save the credited amount against the individual treatment
  data.creditedAmounts[treatmentName] = Number.isFinite(creditedAmount)
    ? creditedAmount
    : 0;

  // Save the individual treatment status and create its notification
  setTreatmentStatusNotification(req, treatmentName, 'Credited');

  res.redirect('/version-48/uk-claims/actual-costs/treatments-within-credit-note');
});


// Treatments included in credit note
router.get(['/treatments-within-credit-note/'], function (req, res) {
  const data = req.session.data;
  const notification = data.creditNoteNotification;

  delete data.creditNoteNotification;

  res.render('version-48/uk-claims/actual-costs/treatments-within-credit-note', {
    data,
    notification,
    treatments: treatmentRecords
  });
});

// Generate S085
router.post([/generate-s085/], function (req, res) {

  const data = req.session.data;

  // Check all three treatments have been credited
  const allTreatmentsCredited =
    data.treatmentStatuses &&
    data.treatmentStatuses['Charlie'] === 'Credited' &&
    data.treatmentStatuses['Joel'] === 'Credited' &&
    data.treatmentStatuses['Elijah'] === 'Credited';

  if (allTreatmentsCredited) {

    // Record that S085 has been generated
    data['s085-generated'] = 'Yes';

    // Set success notification
    data.creditNoteNotification = {
      status: 'S085 generated',
      message: 'S085 generated'
    };

  }

  res.redirect('/version-48/uk-claims/actual-costs/treatments-within-credit-note');

});

// View and edit credit note summary
router.get([/credit-note-summary/], function (req, res) {
  const data = req.session.data;

  // Calculate the number and original value of treatments added
  const summary = calculateCreditNoteSummary(data);

  data.totalTreatmentCount = summary.totalTreatmentCount;
  data.totalAddedAmount = summary.totalAddedAmount;

  // Calculate the total amount credited so far
  const creditedAmounts = data.creditedAmounts || {};

  const totalCreditedAmount = Object.values(creditedAmounts).reduce(
    (total, amount) => total + (Number(amount) || 0),
    0
  );

  data.totalCreditedAmount = totalCreditedAmount.toFixed(2);

  // Check whether at least one treatment has been credited
  const treatmentStatuses = data.treatmentStatuses || {};

  const hasCreditedTreatment = Object.values(treatmentStatuses)
    .includes('Credited');
    
  // Default the summary to read-only when first opened
  if (data['credit-note-summary-editing'] === undefined) {
    data['credit-note-summary-editing'] = 'no';
}
  res.render('version-48/uk-claims/actual-costs/credit-note-summary', {
    data,
    totalTreatmentCount: data.totalTreatmentCount,
    totalAddedAmount: data.totalAddedAmount,
    totalCreditedAmount: data.totalCreditedAmount,
    hasCreditedTreatment
  });
});

// Edit and save credit note summary
router.post([/credit-note-summary/], function (req, res) {
  const data = req.session.data;

  if (data.action === 'editCreditNoteSummary') {

    // Enable the summary fields for editing
    data['credit-note-summary-editing'] = 'yes';

  } else if (data.action === 'saveCreditNoteSummary') {

    // Combine the S085 sent date into DD/MM/YYYY format
    const sentDay = data['date-s085-sent-to-ms-day'] || '';
    const sentMonth = data['date-s085-sent-to-ms-month'] || '';
    const sentYear = data['date-s085-sent-to-ms-year'] || '';

    if (sentDay && sentMonth && sentYear) {
      data['date-s085-sent-to-ms'] = `${sentDay}/${sentMonth}/${sentYear}`;
    }

    // Combine the S085 delivered date into DD/MM/YYYY format
    const deliveredDay = data['date-s085-delivered-to-ms-day'] || '';
    const deliveredMonth = data['date-s085-delivered-to-ms-month'] || '';
    const deliveredYear = data['date-s085-delivered-to-ms-year'] || '';

    if (deliveredDay && deliveredMonth && deliveredYear) {
      data['date-s085-delivered-to-ms'] = `${deliveredDay}/${deliveredMonth}/${deliveredYear}`;
    }

    // Disable editing after saving
    data['credit-note-summary-editing'] = 'no';

  }

  res.redirect('credit-note-summary');
});


// Add an S087 contestation //

// S087 contestations
router.get([/s087-contestations/], function (req, res) {
  const data = req.session.data;

  // Get treatments included in the S087
  const contestedTreatments = data.s087ContestedTreatments || ['Elijah'];
  const treatmentStatuses = data.s087TreatmentStatuses || {};

  // Check whether any treatments have been accepted or rejected
  const anyTreatmentDecided = contestedTreatments.some(treatment =>
    treatmentStatuses[treatment] === 'Accepted' ||
    treatmentStatuses[treatment] === 'Rejected'
  );

  // Calculate the S087 contestation status
  if (
    data['date-s088-sent-to-ms'] &&
    data['s088-sent-to-ms-by']
  ) {
    data.s087WorkflowStatus = 'Complete';

  } else if (data['s088-created'] === 'Yes') {
    data.s087WorkflowStatus = 'Ready to send';

  } else if (anyTreatmentDecided) {
    data.s087WorkflowStatus = 'In progress';

  } else {
    data.s087WorkflowStatus = 'To review';
  }

  res.render('version-48/uk-claims/actual-costs/s087-contestations', {
    data: data,
    s087WorkflowStatus: data.s087WorkflowStatus
  });
});

// Add a newS087 contestation - display S085 master details
router.get([/add-s087-contestation/], function(req, res) {
  const data = req.session.data;

  // Calculate total amount credited across all treatments
  const creditedAmounts = data.creditedAmounts || {};

  const totalCreditedAmount = Object.values(creditedAmounts).reduce(
    (total, amount) => total + (Number(amount) || 0),
    0
  );

  // Retrieve and format the date S085 was sent to the member state
  const storedDateS085SentToMS = data['date-s085-sent-to-ms'];

  let dateS085SentToMS = '8 December 2026'; // Default date if not set

  if (storedDateS085SentToMS) {
    const [day, month, year] = storedDateS085SentToMS.split('/');

    const date = new Date(Number(year), Number(month) - 1, Number(day));

    dateS085SentToMS = date.toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });
  }

  // Calculate the number of treatments in the credit note
  const summary = calculateCreditNoteSummary(data);
  const totalTreatmentCount = summary.totalTreatmentCount;

  res.render('version-48/uk-claims/actual-costs/add-s087-contestation', {
    data,
    totalCreditedAmount: totalCreditedAmount.toFixed(2),
    dateS085SentToMS,
    totalTreatmentCount
  });
});

// Add new S087 contestation
router.post([/add-s087-contestation/], function(req, res) {
  // Date S087 contestation received
  const s087ReceivedDay = req.body['date-s087-contestation-received-day'];
  const s087ReceivedMonth = req.body['date-s087-contestation-received-month'];
  const s087ReceivedYear = req.body['date-s087-contestation-received-year'];
  const dateS087ContestationReceived = s087ReceivedDay && s087ReceivedMonth && s087ReceivedYear
    ? `${s087ReceivedDay}/${s087ReceivedMonth}/${s087ReceivedYear}`
    : '18/12/2026';
  req.session.data['date-s087-contestation-received'] = dateS087ContestationReceived;

  // Date on S087 contestation letter
  const s087LetterDay = req.body['date-on-s087-contestation-letter-day'];
  const s087LetterMonth = req.body['date-on-s087-contestation-letter-month'];
  const s087LetterYear = req.body['date-on-s087-contestation-letter-year'];
  const dateS087ContestationLetter = s087LetterDay && s087LetterMonth && s087LetterYear
    ? `${s087LetterDay}/${s087LetterMonth}/${s087LetterYear}`
    : '18/12/2026';
  req.session.data['date-on-s087-contestation-letter'] = dateS087ContestationLetter;

  // Store other form fields
  req.session.data['s087-number-of-contested-treatments'] = req.body['s087-number-of-contested-treatments'];
  req.session.data['s087-value-contested'] = req.body['s087-value-contested'];


  // Redirect to next screen
  res.redirect('/version-48/uk-claims/actual-costs/upload-s087');
});

// Upload the S087 XML file
router.post([/upload-s087/], function(req, res) {

  // Redirect to check the uploaded file is correct
  res.redirect('/version-48/uk-claims/actual-costs/check-s087-upload');
});

// Check the uploaded file is correct
router.post([/check-s087-upload/], function(req, res) {

  // Redirect to Uploading screen
  res.redirect('/version-48/uk-claims/actual-costs/pause-uploading-s087-treatments');
});

// Check the uploaded file is correct
router.post([/pause-uploading-s087-treatments/], function(req, res) {

  // Redirect to Uploading screen
  res.redirect('/version-48/uk-claims/actual-costs/confirm-contested-treatments');
});

// Confirm contested treatments
router.post([/confirm-contested-treatments/], function(req, res) {
  const data = req.session.data;

  data['add-new-s087'] = 'yes';

  // Record the treatments included in this S087
  data.s087ContestedTreatments = ['Elijah'];

  data.contestedAmounts = data.contestedAmounts || {};
  data.contestedAmounts['Elijah'] = 25.00;

  // Set Elijah's initial S087 contestation status
  data.s087TreatmentStatuses = data.s087TreatmentStatuses || {};
  data.s087TreatmentStatuses['Elijah'] = 'Contested';

  data['treatment-contested'] = 'yes';
  data.creditNoteStatus = 's087-received';

  res.redirect('/version-48/uk-claims/actual-costs/confirmation-s087-added');
});

// Review contested treatments
router.post([/confirmation-s087-added/], function(req, res) {

  // Redirect to the confirmation screen
  res.redirect('/version-48/uk-claims/actual-costs/treatments-in-s087-contestation');
});

// View treatments in S087 contestation
router.get(['/treatments-in-s087-contestation/'], function (req, res) {
  const data = req.session.data;

  // -----------------------------------------
  // Identify the selected treatment
  // -----------------------------------------

  const treatmentName =
    req.query['credit-note-treatment'] ||
    data['credit-note-treatment'] ||
    'Elijah';

  data['credit-note-treatment'] = treatmentName;

  // -----------------------------------------
  // Save the S087 contestation decision
  // -----------------------------------------

  data.s087TreatmentStatuses = data.s087TreatmentStatuses || {};

  if (req.query['treatment-accepted'] === 'yes') {
    data.s087TreatmentStatuses[treatmentName] = 'Accepted';
  }

  // -----------------------------------------
  // Retrieve contested treatments and statuses
  // -----------------------------------------

  const contestedTreatments = data.s087ContestedTreatments || ['Elijah'];
  const s087TreatmentStatuses = data.s087TreatmentStatuses;

  // -----------------------------------------
  // Check whether all contested treatments
  // have been reviewed
  // -----------------------------------------

  const allTreatmentsReviewed = contestedTreatments.length > 0 &&
    contestedTreatments.every(treatment =>
      s087TreatmentStatuses[treatment] === 'Accepted' ||
      s087TreatmentStatuses[treatment] === 'Rejected'
    );

  const anyTreatmentDecided = contestedTreatments.some(treatment =>
    s087TreatmentStatuses[treatment] === 'Accepted' ||
    s087TreatmentStatuses[treatment] === 'Rejected'
  );

  // -----------------------------------------
  // Calculate the overall S087 workflow status
  // -----------------------------------------

  if (data['s088-date-sent-to-ms'] && data['s088-sent-to-ms-by']) {
    data.s087WorkflowStatus = 'Complete';

  } else if (data['s088-created'] === 'Yes') {
    data.s087WorkflowStatus = 'Ready to send';

  } else if (anyTreatmentDecided) {
    data.s087WorkflowStatus = 'In progress';

  } else {
    data.s087WorkflowStatus = 'To review';
  }

  // -----------------------------------------
  // Render the S087 contestation treatments
  // -----------------------------------------

  res.render('version-48/uk-claims/actual-costs/treatments-in-s087-contestation', {
    data: data,
    contestedTreatments: contestedTreatments,
    s087TreatmentStatuses: s087TreatmentStatuses,
    allTreatmentsReviewed: allTreatmentsReviewed,
    s087WorkflowStatus: data.s087WorkflowStatus
  });
});

// View S087 contestation details
router.get([/s087-contestations/], function(req, res) {
  const data = req.session.data;

  // Original credit note (S085) details
  const creditedAmounts = data.creditedAmounts || {};

  const totalCreditedAmount = Object.keys(creditedAmounts).length
    ? Object.values(creditedAmounts).reduce(
        (total, amount) => total + (Number(amount) || 0), 0
      )
    : 674.00;

  const summary = calculateCreditNoteSummary(data);

  const totalTreatmentCount = summary.totalTreatmentCount ||
    3;

  const dateS085SentToMS =
    data['date-s085-sent-to-ms'] || '08/12/2026';


  // S087 contestation details
  const dateS087ContestationReceived =
    data['date-s087-contestation-received'] || '18/12/2026';

  const dateOnS087ContestationLetter =
    data['date-on-s087-contestation-letter'] || '18/12/2026';

  const s087NumberOfContestedTreatments =
    data['s087-number-of-contested-treatments'] || 1;

  const rawContestedValue = String(
    data['s087-value-contested'] || '25.00'
  ).replace(/[£,]/g, '');

  const contestedValue = parseFloat(rawContestedValue);

  const s087ValueContested = Number.isFinite(contestedValue)
    ? contestedValue.toFixed(2)
    : '25.00';

  res.render('version-48/uk-claims/actual-costs/s087-contestation', {
    data,
    totalTreatmentCount,
    totalCreditedAmount: totalCreditedAmount.toFixed(2),
    dateS085SentToMS,
    dateS087ContestationReceived,
    dateOnS087ContestationLetter,
    s087NumberOfContestedTreatments,
    s087ValueContested
  });
});

// Enter the reason for rejecting the member state's contestation
router.post([/reason-for-rejecting-contestation/], function (req, res) {
  const data = req.session.data;
  const treatmentName = data['credit-note-treatment'] || 'Elijah';

  data.creditedTreatmentDetails = data.creditedTreatmentDetails || {};
  data.creditedTreatmentDetails[treatmentName] =
    data.creditedTreatmentDetails[treatmentName] || {};

  const rejectionReason = req.body['reason-for-rejecting-contestation'];

  if (rejectionReason !== undefined) {
    data.creditedTreatmentDetails[treatmentName]['reason-for-rejecting-contestation'] = rejectionReason;
    data['reason-for-rejecting-contestation'] = rejectionReason;
  }

  res.redirect('/version-48/uk-claims/actual-costs/cya-reject-contestation');
});

// Pull through the input data onto the CYA screen
router.get([/cya-reject-contestation/], function (req, res) {
  const data = req.session.data;
  const treatmentName = data['credit-note-treatment'] || 'Elijah';

  data.creditedTreatmentDetails = data.creditedTreatmentDetails || {};
  data.creditedTreatmentDetails[treatmentName] =
    data.creditedTreatmentDetails[treatmentName] || {};

  res.render('version-48/uk-claims/actual-costs/cya-reject-contestation', {
    data: data
  });
});

// Confirm rejection of the member state's contestation
router.post([/cya-reject-contestation/], function (req, res) {
  const data = req.session.data;
  const treatmentName = data['credit-note-treatment'] || 'Elijah';

  // Ensure treatment details exist
  data.creditedTreatmentDetails = data.creditedTreatmentDetails || {};
  data.creditedTreatmentDetails[treatmentName] =
    data.creditedTreatmentDetails[treatmentName] || {};

  // Save the rejection reason against the treatment
  data.creditedTreatmentDetails[treatmentName]['reason-for-rejecting-contestation'] =
    data['reason-for-rejecting-contestation'];

  // Update the S087 contestation status
  data.s087TreatmentStatuses = data.s087TreatmentStatuses || {};
  data.s087TreatmentStatuses[treatmentName] = 'Rejected';

  // Redirect back to the S087 contestation treatments screen
  res.redirect('/version-48/uk-claims/actual-costs/treatments-in-s087-contestation');
});


// Confirm treatments and create S088
router.post([/confirm-treatments-for-s088/], function (req, res) {
  const data = req.session.data;

  // Record the date the S088 was created
  if (!data['date-s088-created']) {
    data['date-s088-created'] = new Date().toLocaleDateString('en-GB');
  }

  // Mark the S088 as created
  data['s088-created'] = 'Yes';

  // Trigger the success notification
  data['show-s088-created-notification'] = 'yes';

  // Redirect to the S088 master screen
  res.redirect('/version-48/uk-claims/actual-costs/s087-contestation-and-s088-reply');
});


// View the S087 contestation and S088 reply overview
router.get([/s087-contestation-and-s088-reply/], function (req, res) {
  const data = req.session.data;

  // -----------------------------------------
  // Helper - format dates in full
  // -----------------------------------------

  function formatDateInFull(date) {
    if (!date) return '';

    const dateString = String(date);

    // If the date is already in full, return it unchanged
    if (/[a-zA-Z]/.test(dateString)) {
      return dateString;
    }

    const parts = dateString.split('/');

    if (parts.length !== 3) {
      return dateString;
    }

    const [day, month, year] = parts;

    const monthNames = [
      'January',
      'February',
      'March',
      'April',
      'May',
      'June',
      'July',
      'August',
      'September',
      'October',
      'November',
      'December'
    ];

    const monthName = monthNames[Number(month) - 1];

    if (!monthName) {
      return dateString;
    }

    return `${Number(day)} ${monthName} ${year}`;
  }


  // -----------------------------------------
  // S085 - Original credit note details
  // -----------------------------------------

  const summary = calculateCreditNoteSummary(data);

  const creditedAmounts = data.creditedAmounts || {};

  const hasCreditedAmounts = Object.keys(creditedAmounts).length > 0;

  const totalTreatmentCount = summary.totalTreatmentCount || 3;

  const totalCreditedAmount = hasCreditedAmounts
    ? Object.values(creditedAmounts).reduce(
        (total, amount) => total + (Number(amount) || 0),
        0
      )
    : 674.00;

  const dateS085SentToMS = formatDateInFull(
    data['date-s085-sent-to-ms'] || '8 December 2026'
  );


  // -----------------------------------------
  // S087 - Contestation details
  // -----------------------------------------

  const dateS087ContestationReceived = formatDateInFull(
    data['date-s087-contestation-received'] || '18 December 2026'
  );

  const dateOnS087ContestationLetter = formatDateInFull(
    data['date-on-s087-contestation-letter'] || '18 December 2026'
  );

  const s087NumberOfContestedTreatments =
    data['s087-number-of-contested-treatments'] || 1;

  const rawContestedValue = String(
    data['s087-value-contested'] || '25.00'
  ).replace(/[£,]/g, '');

  const parsedContestedValue = parseFloat(rawContestedValue);

  const s087ValueContested = Number.isFinite(parsedContestedValue)
    ? parsedContestedValue.toFixed(2)
    : '25.00';


  // -----------------------------------------
  // S088 - Reply details
  // -----------------------------------------

  const contestedTreatments = data.s087ContestedTreatments || [];

  const s087TreatmentStatuses = data.s087TreatmentStatuses || {};

  const contestedAmounts = data.contestedAmounts || {};

  const hasS088WorkflowData =
    data['s088-created'] === 'Yes' ||
    Object.keys(s087TreatmentStatuses).length > 0;

  const totalReplies =
    Number(data['s087-number-of-contested-treatments']) ||
    contestedTreatments.length ||
    1;

  let acceptedAmount = 0;

  contestedTreatments.forEach(treatment => {
    if (s087TreatmentStatuses[treatment] === 'Accepted') {
      acceptedAmount += Number(contestedAmounts[treatment]) || 0;
    }
  });

  // Show the example amount before the S088 workflow has been completed
  if (!hasS088WorkflowData) {
    acceptedAmount = 25.00;
  }

  acceptedAmount = Number(acceptedAmount.toFixed(2));


    // -----------------------------------------
    // Revised credit note totals
    // -----------------------------------------

    const hasAcceptedContestation = contestedTreatments.some(
      treatment => s087TreatmentStatuses[treatment] === 'Accepted'
    );

    const showRevisedCreditNote = hasAcceptedContestation;

    // Start with the original S085 credit note total
    let revisedTotalCost = totalCreditedAmount;

    // Reduce the total by the amount accepted by the Member State
    if (hasAcceptedContestation) {
      contestedTreatments.forEach(treatment => {
        if (s087TreatmentStatuses[treatment] === 'Accepted') {
          const contestedAmount = parseFloat(
            String(contestedAmounts[treatment] || '0').replace(/[£,]/g, '')
          ) || 0;

          revisedTotalCost -= contestedAmount;
        }
      });
    }

    revisedTotalCost = Number(revisedTotalCost.toFixed(2));

    // The number of treatments remains unchanged when a partial
    // amount of a treatment cost is accepted
    const revisedTreatmentCount = totalTreatmentCount;


  // -----------------------------------------
  // S088 - Creation and delivery dates
  // -----------------------------------------

  const dateS088Created = '18 December 2026';

  const dateS088SentToMS = formatDateInFull(
    data['date-s088-sent-to-ms']
  );

  const s088SentToMSBy = data['s088-sent-to-ms-by'] || '18 December 2026';

  const dateS088DeliveredToMS = formatDateInFull(
    data['date-s088-delivered-to-ms']
  );


  // -----------------------------------------
  // S088 - Created notification
  // -----------------------------------------

  const showS088CreatedNotification =
    data['show-s088-created-notification'] === 'yes';

  // Only show the notification once
  if (showS088CreatedNotification) {
    data['show-s088-created-notification'] = '';
  }


  // -----------------------------------------
  // Render page
  // -----------------------------------------

  res.render(
    'version-48/uk-claims/actual-costs/s087-contestation-and-s088-reply',
    {
      data,

      // S085
      dateS085SentToMS,
      totalTreatmentCount,
      totalCreditedAmount: totalCreditedAmount.toFixed(2),

      // S087
      dateS087ContestationReceived,
      dateOnS087ContestationLetter,
      s087NumberOfContestedTreatments,
      s087ValueContested,

      // S088
      dateS088Created,
      totalReplies,
      acceptedAmount: acceptedAmount.toFixed(2),
      dateS088SentToMS,
      s088SentToMSBy,
      dateS088DeliveredToMS,

      // Revised credit note
      showRevisedCreditNote,
      revisedTreatmentCount,
      revisedTotalCost: revisedTotalCost.toFixed(2),

      // Notification
      showS088CreatedNotification
    }
  );
});


// Edit and save S088 sending details on the contestation overview
router.post(['/s087-contestation-and-s088-reply/'], function (req, res) {
  const data = req.session.data;

  if (req.body.action === 'editS088Master') {

    // Enable editing
    data['s088-master-editing'] = 'yes';

  } else if (req.body.action === 'saveS088Master') {

    // Save date S088 was sent to Member State
    const sentDay = req.body['date-s088-sent-to-ms-day'];
    const sentMonth = req.body['date-s088-sent-to-ms-month'];
    const sentYear = req.body['date-s088-sent-to-ms-year'];

    if (sentDay && sentMonth && sentYear) {
      data['date-s088-sent-to-ms'] =
        `${sentDay}/${sentMonth}/${sentYear}`;
    } else {
      data['date-s088-sent-to-ms'] = '';
    }

    // Save who sent the S088
    data['s088-sent-to-ms-by'] =
      (req.body['s088-sent-to-ms-by'] || '').trim();

    // Save date S088 was delivered to Member State
    const deliveredDay = req.body['date-s088-delivered-to-ms-day'];
    const deliveredMonth = req.body['date-s088-delivered-to-ms-month'];
    const deliveredYear = req.body['date-s088-delivered-to-ms-year'];

    if (deliveredDay && deliveredMonth && deliveredYear) {
      data['date-s088-delivered-to-ms'] =
        `${deliveredDay}/${deliveredMonth}/${deliveredYear}`;
    } else {
      data['date-s088-delivered-to-ms'] = '';
    }

    // Update S087 contestation status and Credit note status
    if (
      data['date-s088-sent-to-ms'] &&
      data['s088-sent-to-ms-by']
    ) {
      data.s087WorkflowStatus = 'Complete';
      data.creditNoteStatus = 's088-sent-to-ms';

    } else if (data['s088-created'] === 'Yes') {
      data.s087WorkflowStatus = 'Ready to send';

    } else {
      data.s087WorkflowStatus = 'In progress';
    }

    // Disable editing after saving
    data['s088-master-editing'] = 'no';
  }

  res.redirect(
    '/version-48/uk-claims/actual-costs/s087-contestation-and-s088-reply'
  );
});

// Pull through treatments onto the Review revised credit note (S085) screen
router.get([/review-revised-s085/], function (req, res) {
  const data = req.session.data;

  const additionalTreatments = data.revisedS085AdditionalTreatments || [];
  const additionalTreatmentsTotal = Number(data.revisedS085AdditionalTotal || 0);

  // Clear the previous Yes/No selection when returning to the review screen
  delete data['add-more-treatments-to-revised-s085'];

  res.render('version-48/uk-claims/actual-costs/review-revised-s085', {
    data,
    additionalTreatments,
    additionalTreatmentsTotal
  });
});

// Review revised credit note (S085)
router.post([/review-revised-s085/], function (req, res) {
  const data = req.session.data;

  data['add-more-treatments-to-revised-s085'] =
    req.body['add-more-treatments-to-revised-s085'];

  if (data['add-more-treatments-to-revised-s085'] === 'Yes') {

    // Start a separate selection for additional treatments
    data.revisedS085AdditionalTreatments = [];
    data.revisedS085AdditionalTreatmentIds = [];

    // Clear any previous creation flag
    delete data['revised-s085-added'];

    res.redirect('/version-48/uk-claims/actual-costs/add-treatments-to-revised-s085');

  } else {

    data['revised-s085-added'] = 'Yes';
    data.creditNoteNotification = 'revised-s085-treatments-added';

    res.redirect('/version-48/uk-claims/actual-costs/credit-notes');

  }
});

// Add additional treatments to revised S085
router.post([/add-treatments-to-revised-s085/], function (req, res) {
  const data = req.session.data;

  let selectedIds = req.body.additionalTreatments || [];

  if (!Array.isArray(selectedIds)) {
    selectedIds = [selectedIds];
  }

  const availableTreatments = [
  {
    id: '559015575',
    firstName: 'Barbara',
    lastName: 'Bennett',
    entitlement: 'EHIC',
    initialCost: '560.00',
    previouslyCreditedCost: '0.00',
    revisedCost: '560.00',
    agreement: 'TCA'
  },
  {
    id: '559015567',
    firstName: 'Aspyn',
    lastName: 'Davies',
    entitlement: 'EHIC',
    initialCost: '668.00',
    previouslyCreditedCost: '0.00',
    revisedCost: '668.00',
    agreement: 'TCA'
  },
  {
    id: '559015580',
    firstName: 'Harry',
    lastName: 'Hernandez',
    entitlement: 'EHIC',
    initialCost: '802.00',
    previouslyCreditedCost: '0.00',
    revisedCost: '802.00',
    agreement: 'TCA'
  },
  {
    id: '559015566',
    firstName: 'Sandra',
    lastName: 'Hughes',
    entitlement: 'EHIC',
    initialCost: '646.00',
    previouslyCreditedCost: '0.00',
    revisedCost: '646.00',
    agreement: 'TCA'
  },
  {
    id: '559015578',
    firstName: 'Scott',
    lastName: 'Hughes',
    entitlement: 'EHIC',
    initialCost: '182.00',
    previouslyCreditedCost: '0.00',
    revisedCost: '182.00',
    agreement: 'TCA'
  }
];

  // Save additional treatments separately from original S085 treatments
  data.revisedS085AdditionalTreatments = availableTreatments.filter(
    treatment => selectedIds.includes(treatment.id)
  );

  data.revisedS085AdditionalTreatmentIds =
    data.revisedS085AdditionalTreatments.map(treatment => treatment.id);

  // Calculate the total cost of the additional treatments
  const additionalTreatmentsTotal =
    data.revisedS085AdditionalTreatments.reduce((total, treatment) => {
      return total + Number(treatment.revisedCost);
    }, 0);

  data.revisedS085AdditionalTotal = additionalTreatmentsTotal.toFixed(2);

  res.redirect('/version-48/uk-claims/actual-costs/review-revised-s085');
});
module.exports = router;