const { parseParticipants, parseQuestions } = require('../utils/excelParser');

exports.importParticipants = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'No file uploaded'
      });
    }

    const participants = parseParticipants(req.file.buffer);

    if (!participants.length) {
      return res.status(400).json({
        success: false,
        message: 'No valid participants found'
      });
    }

    return res.json({
      success: true,
      participants
    });
  } catch (error) {
    console.error('Import participants error:', error);
    return res.status(500).json({
      success: false,
      message: 'Error processing participants file'
    });
  }
};

exports.importQuestions = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'No file uploaded'
      });
    }

    const questions = parseQuestions(req.file.buffer);

    if (!questions.length) {
      return res.status(400).json({
        success: false,
        message: 'No valid questions found'
      });
    }

    return res.json({
      success: true,
      questions
    });
  } catch (error) {
    console.error('Import questions error:', error);
    return res.status(500).json({
      success: false,
      message: 'Error processing questions file'
    });
  }
};