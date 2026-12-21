"use strict";

const TestBank = require("../../models/TestBank");
const Dataset = require("../../models/Dataset");
const TestGroup = require("../../models/TestGroup");
const Test = require("../../models/Test");

const MAX_OPTIONS = 25;

/**
 * لیست بانک‌های سوال فعال.
 * @returns {Promise<Array<{_id:string,title:string,testType:string,questionCount:number}>>}
 */
async function loadTestBanks() {
  const banks = await TestBank.find({ isActive: { $ne: false } })
    .select("title testType questionMode questions createdAt")
    .sort({ createdAt: -1 })
    .limit(MAX_OPTIONS)
    .lean();

  return banks.map((b) => ({
    _id: String(b._id),
    title: b.title,
    testType: b.testType || "—",
    questionMode: b.questionMode,
    questionCount: Array.isArray(b.questions) ? b.questions.length : 0,
  }));
}

/**

 * @param {string} testBankId
 * @returns {Promise<Array<{_id:string,title:string,answerCount:number}>>}
 */
async function loadDatasets(testBankId) {
  if (!testBankId || !/^[0-9a-fA-F]{24}$/.test(String(testBankId))) return [];

  const list = await Dataset.find({ testBankId })
    .select("title description answers createdAt")
    .sort({ createdAt: -1 })
    .limit(MAX_OPTIONS)
    .lean();

  return list.map((d) => ({
    _id: String(d._id),
    title: d.title,
    description: d.description || "",
    answerCount: Array.isArray(d.answers) ? d.answers.length : 0,
  }));
}

/**
 * @returns {Promise<Array<{_id:string,name:string,organization:string}>>}
 */
async function loadTestGroups() {
  const list = await TestGroup.find({ isActive: { $ne: false } })
    .select("name organization category testIds")
    .sort({ createdAt: -1 })
    .limit(MAX_OPTIONS)
    .lean();

  return list.map((g) => ({
    _id: String(g._id),
    name: g.name,
    organization: g.organization || "—",
    category: g.category || "",
    testCount: Array.isArray(g.testIds) ? g.testIds.length : 0,
  }));
}

/**
 * @returns {Promise<Array>}
 */
async function loadExams() {
  const list = await Test.find()
    .select("title testCode startTime duration isActive testDate participants")
    .sort({ createdAt: -1 })
    .limit(MAX_OPTIONS)
    .lean();

  return list.map((t) => ({
    _id: String(t._id),
    title: t.title,
    testCode: t.testCode || null,
    startTime: t.startTime,
    testDate: t.testDate,
    duration: t.duration,
    isActive: t.isActive,
    participantCount: Array.isArray(t.participants) ? t.participants.length : 0,
  }));
}

/**
 * @param {string} loaderName
 * @param {object} state 
 * @returns {Promise<object>} 
 */
async function load(loaderName, state = {}) {
  const collected = state.collected || {};

  switch (loaderName) {
    case "testBanks":
      return { testBanks: await loadTestBanks() };

    case "datasets":
      return { datasets: await loadDatasets(collected.testBankId) };

    case "testGroups":
      return { testGroups: await loadTestGroups() };

    case "exams":
      return { exams: await loadExams() };

    default:
      return {};
  }
}

module.exports = {
  load,
  loadTestBanks,
  loadDatasets,
  loadTestGroups,
  loadExams,
};
