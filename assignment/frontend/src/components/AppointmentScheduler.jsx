import React, { useState } from 'react';
import { Calendar, Clock, AlertCircle, CheckCircle, Upload, Type, FileText, Loader, Copy } from 'lucide-react';

const AppointmentScheduler = () => {
  const [inputText, setInputText] = useState('');
  const [imageFile, setImageFile] = useState(null);
  const [imagePreview, setImagePreview] = useState(null);
  const [processing, setProcessing] = useState(false);
  const [processingStatus, setProcessingStatus] = useState('');
  const [results, setResults] = useState(null);
  const [activeTab, setActiveTab] = useState('text');
  const [copied, setCopied] = useState(false);

  const testCases = [
    'Book dentist next Friday at 3pm',
    'Schedule doctor appointment tomorrow at 10am',
    'Need cardio checkup next Monday 2:30pm',
    'Dentist appointment on 25/12/2025 at 4pm',
    'See orthopedic doctor today at 11:30am'
  ];

  const processAppointment = async () => {
    setProcessing(true);
    setResults(null);
    setProcessingStatus('');

    try {
      let rawText = '';

      if (activeTab === 'text' && inputText.trim()) {
        rawText = inputText.trim();
        setProcessingStatus('Processing text...');
      } else if (activeTab === 'image' && imageFile) {
        const base64Data = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result.split(',')[1]);
          reader.onerror = () => reject(new Error('Failed to read file'));
          reader.readAsDataURL(imageFile);
        });
        
        setProcessingStatus('Processing image with OCR...');
        const ocrResponse = await fetch('/api/ocr', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            base64: base64Data,
            mediaType: imageFile.type || 'image/jpeg'
          })
        });

        if (!ocrResponse.ok) {
          throw new Error(`OCR failed: ${ocrResponse.statusText}`);
        }

        const ocrData = await ocrResponse.json();
        rawText = ocrData.raw_text || '';
        
        if (!rawText) {
          throw new Error('OCR could not extract text from the image');
        }
      } else {
        throw new Error('Please enter text or select an image');
      }

      setProcessingStatus('Processing appointment...');
      const response = await fetch('/api/process', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ raw_text: rawText })
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.message || `Backend error: ${response.statusText}`);
      }

      const data = await response.json();
      setResults(data);
      setProcessingStatus('');
    } catch (error) {
      console.error('Error:', error);
      setResults({
        step1: { raw_text: '', confidence: 0 },
        step2: null,
        step3: null,
        step4: { status: 'error', message: error.message }
      });
    }

    setProcessing(false);
  };

  const handleImageUpload = (e) => {
    const file = e.target.files[0];
    if (file) {
      setImageFile(file);
      const reader = new FileReader();
      reader.onload = (event) => setImagePreview(event.target.result);
      reader.readAsDataURL(file);
    }
  };

  const copyToClipboard = (text) => {
    navigator.clipboard.writeText(JSON.stringify(text, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 p-6">
      <div className="max-w-6xl mx-auto">
        <div className="bg-white rounded-2xl shadow-2xl overflow-hidden">
          {/* Header */}
          <div className="bg-gradient-to-r from-blue-600 to-indigo-600 p-8 text-white">
            <h1 className="text-4xl font-bold mb-2">AI Appointment Scheduler</h1>
            <p className="text-blue-100">OCR → Entity Extraction → Normalization Pipeline</p>
          </div>

          {/* Main Content */}
          <div className="p-8">
            {/* Input Section */}
            <div className="mb-8">
              <div className="flex gap-4 mb-4">
                <button
                  onClick={() => setActiveTab('text')}
                  className={`flex items-center gap-2 px-4 py-2 rounded-lg font-medium transition ${
                    activeTab === 'text'
                      ? 'bg-blue-600 text-white'
                      : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
                  }`}
                >
                  <Type size={18} />
                  Text Input
                </button>
                <button
                  onClick={() => setActiveTab('image')}
                  className={`flex items-center gap-2 px-4 py-2 rounded-lg font-medium transition ${
                    activeTab === 'image'
                      ? 'bg-blue-600 text-white'
                      : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
                  }`}
                >
                  <Upload size={18} />
                  Image Upload (OCR.space)
                </button>
              </div>

              {activeTab === 'text' ? (
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Enter appointment request:
                  </label>
                  <textarea
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                    className="w-full p-4 border-2 border-gray-300 rounded-lg focus:border-blue-500 focus:outline-none"
                    rows="3"
                    placeholder="e.g., Book dentist next Friday at 3pm"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Upload image with appointment text:
                  </label>
                  <div className="border-2 border-dashed border-gray-300 rounded-lg p-8 text-center hover:border-blue-500 transition">
                    {!imagePreview ? (
                      <>
                        <Upload className="mx-auto mb-4 text-gray-400" size={48} />
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleImageUpload}
                          className="hidden"
                          id="image-upload"
                        />
                        <label htmlFor="image-upload" className="cursor-pointer">
                          <span className="text-blue-600 font-medium hover:underline">
                            Click to upload
                          </span>
                          <span className="text-gray-600"> or drag and drop</span>
                        </label>
                        <p className="text-xs text-gray-500 mt-2">
                          Supports: PNG, JPG, JPEG, WebP
                        </p>
                      </>
                    ) : (
                      <div>
                        <img
                          src={imagePreview}
                          alt="Preview"
                          className="max-h-64 mx-auto rounded-lg shadow-md mb-4"
                        />
                        <p className="text-sm text-green-600 font-medium">
                          ✓ Image loaded: {imageFile.name}
                        </p>
                        <button
                          onClick={() => {
                            setImageFile(null);
                            setImagePreview(null);
                          }}
                          className="mt-2 text-sm text-red-600 hover:underline"
                        >
                          Remove image
                        </button>
                      </div>
                    )}
                  </div>
                  {processingStatus && (
                    <div className="mt-4 p-3 bg-blue-50 rounded-lg text-sm text-blue-700 flex items-center gap-2">
                      <Loader className="animate-spin" size={16} />
                      {processingStatus}
                    </div>
                  )}
                </div>
              )}

              <div className="mt-4 flex gap-4">
                <button
                  onClick={processAppointment}
                  disabled={(!inputText && !imageFile) || processing}
                  className="flex-1 bg-blue-600 text-white px-6 py-3 rounded-lg font-semibold hover:bg-blue-700 disabled:bg-gray-400 disabled:cursor-not-allowed transition flex items-center justify-center gap-2"
                >
                  {processing ? (
                    <>
                      <Loader className="animate-spin" size={20} />
                      Processing...
                    </>
                  ) : (
                    'Process Appointment'
                  )}
                </button>
              </div>

              {activeTab === 'text' && (
                <div className="mt-6">
                  <p className="text-sm font-medium text-gray-700 mb-2">Quick test cases:</p>
                  <div className="flex flex-wrap gap-2">
                    {testCases.map((test, idx) => (
                      <button
                        key={idx}
                        onClick={() => setInputText(test)}
                        className="text-xs bg-gray-100 hover:bg-gray-200 px-3 py-1 rounded-full transition"
                      >
                        {test}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Results Section */}
            {results && (
              <div className="space-y-6 border-t pt-8">
                <h2 className="text-2xl font-bold text-gray-800">Pipeline Results</h2>

                {/* Step 1: OCR/Text */}
                <div className="bg-blue-50 border-l-4 border-blue-500 p-6 rounded-lg">
                  <div className="flex items-center gap-2 mb-4">
                    <FileText className="text-blue-600" size={24} />
                    <h3 className="text-lg font-bold text-gray-800">
                      Step 1: {activeTab === 'image' ? 'OCR Text Extraction' : 'Text Input'}
                    </h3>
                  </div>
                  <div className="bg-white p-4 rounded border text-sm space-y-2">
                    <p className="font-medium">Raw Text:</p>
                    <p className="text-gray-700 whitespace-pre-wrap break-words">
                      {results.step1?.raw_text || 'N/A'}
                    </p>
                    <p className="text-xs text-gray-600">
                      Confidence: {(results.step1?.confidence * 100).toFixed(0)}%
                    </p>
                  </div>
                </div>

                {/* Step 2: Entity Extraction */}
                {results.step2 && (
                  <div className="bg-purple-50 border-l-4 border-purple-500 p-6 rounded-lg">
                    <div className="flex items-center gap-2 mb-4">
                      <Calendar className="text-purple-600" size={24} />
                      <h3 className="text-lg font-bold text-gray-800">Step 2: Entity Extraction</h3>
                    </div>
                    <div className="bg-white p-4 rounded border">
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
                        <div>
                          <p className="font-medium text-gray-700">Date Phrase</p>
                          <p className="text-blue-600 font-semibold">
                            {results.step2.entities?.date_phrase || 'Not found'}
                          </p>
                        </div>
                        <div>
                          <p className="font-medium text-gray-700">Time Phrase</p>
                          <p className="text-blue-600 font-semibold">
                            {results.step2.entities?.time_phrase || 'Not found'}
                          </p>
                        </div>
                        <div>
                          <p className="font-medium text-gray-700">Department</p>
                          <p className="text-blue-600 font-semibold">
                            {results.step2.entities?.department || 'Not found'}
                          </p>
                        </div>
                      </div>
                      <p className="text-xs text-gray-600 mt-3">
                        Confidence: {(results.step2.entities_confidence * 100).toFixed(0)}%
                      </p>
                    </div>
                  </div>
                )}

                {/* Step 3: Normalization */}
                {results.step3 && (
                  <div className="bg-green-50 border-l-4 border-green-500 p-6 rounded-lg">
                    <div className="flex items-center gap-2 mb-4">
                      <Clock className="text-green-600" size={24} />
                      <h3 className="text-lg font-bold text-gray-800">
                        Step 3: Normalization (Asia/Kolkata)
                      </h3>
                    </div>
                    {results.step3.normalized ? (
                      <div className="bg-white p-4 rounded border">
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
                          <div>
                            <p className="font-medium text-gray-700">Date (ISO)</p>
                            <p className="text-green-600 font-semibold">
                              {results.step3.normalized?.date}
                            </p>
                          </div>
                          <div>
                            <p className="font-medium text-gray-700">Time (24h)</p>
                            <p className="text-green-600 font-semibold">
                              {results.step3.normalized?.time}
                            </p>
                          </div>
                          <div>
                            <p className="font-medium text-gray-700">Timezone</p>
                            <p className="text-green-600 font-semibold">
                              {results.step3.normalized?.tz}
                            </p>
                          </div>
                        </div>
                        <p className="text-xs text-gray-600 mt-3">
                          Confidence: {(results.step3.normalization_confidence * 100).toFixed(0)}%
                        </p>
                      </div>
                    ) : (
                      <div className="bg-white p-4 rounded border text-red-600">
                        {results.step3.error || 'Failed to normalize'}
                      </div>
                    )}
                  </div>
                )}

                {/* Step 4: Final Result */}
                <div
                  className={`border-l-4 p-6 rounded-lg ${
                    results.step4?.status === 'ok'
                      ? 'bg-emerald-50 border-emerald-500'
                      : 'bg-amber-50 border-amber-500'
                  }`}
                >
                  <div className="flex items-center gap-2 mb-4">
                    {results.step4?.status === 'ok' ? (
                      <CheckCircle className="text-emerald-600" size={24} />
                    ) : (
                      <AlertCircle className="text-amber-600" size={24} />
                    )}
                    <h3 className="text-lg font-bold text-gray-800">Step 4: Final Result</h3>
                  </div>

                  {results.step4?.status === 'ok' ? (
                    <div className="bg-white p-4 rounded border">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm mb-4">
                        <div>
                          <p className="font-medium text-gray-700">Appointment ID</p>
                          <p className="text-emerald-600 font-semibold text-xs">
                            {results.step4.appointment?.id}
                          </p>
                        </div>
                        <div>
                          <p className="font-medium text-gray-700">Department</p>
                          <p className="text-emerald-600 font-semibold">
                            {results.step4.appointment?.department}
                          </p>
                        </div>
                        <div>
                          <p className="font-medium text-gray-700">Date & Time</p>
                          <p className="text-emerald-600 font-semibold">
                            {results.step4.appointment?.date} @ {results.step4.appointment?.time}
                          </p>
                        </div>
                        <div>
                          <p className="font-medium text-gray-700">Location</p>
                          <p className="text-emerald-600 font-semibold">
                            {results.step4.appointment?.location}
                          </p>
                        </div>
                        <div className="md:col-span-2">
                          <p className="font-medium text-gray-700">Timezone</p>
                          <p className="text-emerald-600 font-semibold">
                            {results.step4.appointment?.tz}
                          </p>
                        </div>
                        <div className="md:col-span-2">
                          <p className="font-medium text-gray-700">Status</p>
                          <p className="text-emerald-600 font-semibold capitalize">
                            {results.step4.appointment?.status}
                          </p>
                        </div>
                      </div>
                      <div className="border-t pt-3 text-xs text-gray-500">
                        Created: {new Date(results.step4.appointment?.created_at).toLocaleString()}
                      </div>
                      <div className="flex gap-2 mt-3">
                        <button
                          onClick={() => copyToClipboard(results.step4)}
                          className="flex items-center gap-1 px-3 py-1 bg-emerald-100 text-emerald-700 rounded text-sm hover:bg-emerald-200"
                        >
                          <Copy size={14} />
                          {copied ? 'Copied!' : 'Copy JSON'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="bg-white p-4 rounded border">
                      <p className="text-amber-700 font-medium">
                        {results.step4?.message}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer Info */}
        <div className="mt-8 bg-white rounded-xl shadow-lg p-6">
          <h2 className="text-xl font-bold text-gray-800 mb-4">How It Works</h2>
          <div className="grid md:grid-cols-2 gap-6 text-sm">
            <div>
              <h3 className="font-semibold text-gray-700 mb-2">✓ Text & Image Input</h3>
              <p className="text-gray-600">
                Type appointment requests or upload image scans. OCR.space extracts text automatically.
              </p>
            </div>
            <div>
              <h3 className="font-semibold text-gray-700 mb-2">✓ Entity Extraction</h3>
              <p className="text-gray-600">
                Identifies date phrases, time phrases, and medical departments using pattern matching.
              </p>
            </div>
            <div>
              <h3 className="font-semibold text-gray-700 mb-2">✓ Normalization</h3>
              <p className="text-gray-600">
                Converts relative dates (next Friday, tomorrow) to ISO format in Asia/Kolkata timezone.
              </p>
            </div>
            <div>
              <h3 className="font-semibold text-gray-700 mb-2">✓ Guardrails</h3>
              <p className="text-gray-600">
                Returns needs_clarification when ambiguous or missing critical information.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AppointmentScheduler;
