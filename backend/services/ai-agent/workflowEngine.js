"use strict";

const AIWorkflow = require("../../models/AIWorkflow");
const AIAuditLog = require("../../models/AIAuditLog");
const { executeTool } = require("./toolRegistry");
const ConversationManager = require("./conversationManager");

async function createWorkflow(options) {
  const { sessionId, name, description, steps, input } = options;

  const workflow = await AIWorkflow.create({
    sessionId,
    userId: "admin",
    name,
    description: description || "",
    status: "pending",
    steps: steps.map((s) => ({
      name: s.name,
      type: s.type,
      status: "pending",
      input: s.input || {},
      output: null,
      error: null,
      retryCount: 0,
      maxRetries: 3,
    })),
    currentStepIndex: 0,
    input: input || {},
    createdResources: [],
    undoStack: [],
  });

  return workflow;
}

async function executeNextStep(workflowId) {
  const workflow = await AIWorkflow.findById(workflowId);
  if (!workflow) throw new Error(`Workflow not found: ${workflowId}`);

  if (
    workflow.status === "completed" ||
    workflow.status === "failed" ||
    workflow.status === "cancelled"
  ) {
    return { completed: true, workflow };
  }

  const stepIndex = workflow.currentStepIndex;
  if (stepIndex >= workflow.steps.length) {
    workflow.status = "completed";
    workflow.output = { completedAt: new Date().toISOString() };
    await workflow.save();
    return { completed: true, workflow };
  }

  const step = workflow.steps[stepIndex];

  // Already completed — skip to next
  if (step.status === "completed") {
    workflow.currentStepIndex = stepIndex + 1;
    await workflow.save();
    return executeNextStep(workflowId);
  }

  // Check dependencies
  if (!_checkDependencies(workflow, stepIndex)) {
    return { completed: false, blocked: true, step: step.toObject(), workflow };
  }

  // Execute
  step.status = "in_progress";
  step.startedAt = new Date();
  workflow.status = "in_progress";
  await workflow.save();

  try {
    const result = await executeTool(step.type, step.input);

    step.status = "completed";
    step.output = result;
    step.completedAt = new Date();
    workflow.currentStepIndex = stepIndex + 1;

    if (result.resourceType) {
      workflow.createdResources.push({
        type: result.resourceType,
        id: result.resourceId || "",
        title: result.title || "",
      });
    }

    await workflow.save();
    return { completed: false, step: step.toObject(), result, workflow };
  } catch (err) {
    step.error = err.message;
    step.retryCount = (step.retryCount || 0) + 1;

    if (step.retryCount >= step.maxRetries) {
      step.status = "failed";
      workflow.status = "failed";
      workflow.error = `Step "${step.name}" failed: ${err.message}`;
      await workflow.save();
      throw err;
    }

    step.status = "pending";
    await workflow.save();
    throw err;
  }
}

async function runWorkflow(options) {
  const workflow = await createWorkflow(options);
  const results = [];

  let completed = false;
  while (!completed) {
    try {
      const result = await executeNextStep(workflow._id);
      completed = result.completed;
      if (result.step) {
        results.push({
          step: result.step.name,
          status: "completed",
          output: result.result,
        });
      }
    } catch (err) {
      results.push({ error: err.message });
      break;
    }
  }

  const finalWorkflow = await AIWorkflow.findById(workflow._id);
  return { workflow: finalWorkflow, results };
}


async function rememberWorkflowResources(workflow, sessionId) {
  for (const resource of workflow.createdResources || []) {
    await ConversationManager.rememberResource(
      sessionId,
      resource.type,
      resource.id,
      resource.title,
      {},
    );
  }
}

function _checkDependencies(workflow, stepIndex) {
  const step = workflow.steps[stepIndex];
  if (!step.dependsOn || step.dependsOn.length === 0) return true;

  const completedNames = workflow.steps
    .slice(0, stepIndex)
    .filter((s) => s.status === "completed")
    .map((s) => s.name);

  return step.dependsOn.every((dep) => completedNames.includes(dep));
}

async function getWorkflowStatus(workflowId) {
  return AIWorkflow.findById(workflowId).lean();
}

async function cancelWorkflow(workflowId) {
  return AIWorkflow.findByIdAndUpdate(
    workflowId,
    { status: "cancelled", error: "Cancelled by user" },
    { new: true },
  );
}

module.exports = {
  createWorkflow,
  executeNextStep,
  runWorkflow,
  rememberWorkflowResources,
  getWorkflowStatus,
  cancelWorkflow,
};
